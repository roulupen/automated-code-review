/**
 * PR Code Review AI - Background Service Worker
 * Orchestrates the code review process and handles LLM communication
 */

// Import LLM prompt generator
import { generateReviewPrompt, generateAggregationPrompt, SYSTEM_PROMPT } from './utils/llm-prompt.js';

/**
 * Configuration defaults
 */
const DEFAULT_CONFIG = {
  maxTokensPerRequest: 4096,
  maxChunkSize: 8000, // Characters per chunk for batching
  chunkOverlap: 200, // Context overlap between chunks
  maxRetries: 3,
  retryDelay: 1000
};

/**
 * Review state management
 */
const reviewState = {
  inProgress: false,
  tabId: null,
  prInfo: null,
  settings: null,
  files: [],
  fileReviews: [],
  currentFileIndex: 0
};

/**
 * Message handler for popup communication
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.action) {
    case 'startReview':
      handleStartReview(message, sendResponse);
      return true; // Keep channel open for async
    
    case 'extractionProgress':
      // Forward extraction progress to popup
      notifyPopup({
        action: 'progressUpdate',
        current: message.current,
        total: message.total,
        status: message.status
      });
      sendResponse({ received: true });
      return false;
    
    case 'getReviewStatus':
      sendResponse({
        inProgress: reviewState.inProgress,
        currentFile: reviewState.currentFileIndex,
        totalFiles: reviewState.files.length
      });
      return false;
    
    case 'cancelReview':
      cancelReview();
      sendResponse({ cancelled: true });
      return false;
    
    default:
      return false;
  }
});

/**
 * Handle the start review request
 */
async function handleStartReview(message, sendResponse) {
  if (reviewState.inProgress) {
    sendResponse({ success: false, error: 'Review already in progress' });
    return;
  }
  
  try {
    // Initialize state
    reviewState.inProgress = true;
    reviewState.tabId = message.tabId;
    reviewState.prInfo = message.prInfo;
    reviewState.settings = message.settings;
    reviewState.files = [];
    reviewState.fileReviews = [];
    reviewState.currentFileIndex = 0;
    
    sendResponse({ success: true, message: 'Review started' });
    
    // Start the review process
    await executeReview();
    
  } catch (error) {
    console.error('Review start error:', error);
    sendResponse({ success: false, error: error.message });
    reviewState.inProgress = false;
  }
}

/**
 * Execute the full review process
 */
async function executeReview() {
  console.log('[DEBUG] ==========================================');
  console.log('[DEBUG] STARTING CODE REVIEW PROCESS');
  console.log('[DEBUG] ==========================================');
  console.log('[DEBUG] Settings:', JSON.stringify({
    ...reviewState.settings,
    apiKey: reviewState.settings?.apiKey ? '***HIDDEN***' : 'NOT SET'
  }, null, 2));
  
  try {
    // Step 1: Extract files from the page
    console.log('[DEBUG] Step 1: Extracting files from page...');
    notifyPopup({
      action: 'progressUpdate',
      current: 0,
      total: 0,
      status: 'Extracting code from PR...'
    });
    
    const extractionResult = await extractFilesFromTab();
    console.log('[DEBUG] Extraction result:', extractionResult.success ? 'SUCCESS' : 'FAILED');
    
    if (!extractionResult.success) {
      console.error('[DEBUG] Extraction failed:', extractionResult.error);
      throw new Error(extractionResult.error || 'Failed to extract files');
    }
    
    reviewState.files = extractionResult.data.files;
    const totalFiles = reviewState.files.length;
    
    console.log('[DEBUG] Total files extracted:', totalFiles);
    console.log('[DEBUG] Files:', reviewState.files.map(f => ({
      path: f.path,
      language: f.language,
      diffLength: f.diff?.length || 0,
      skipped: f.skipped
    })));
    
    if (totalFiles === 0) {
      console.error('[DEBUG] No files found in PR!');
      throw new Error('No files found in this PR');
    }
    
    // Step 2: Review each file (or batch)
    console.log('[DEBUG] Step 2: Creating batches for LLM processing...');
    notifyPopup({
      action: 'progressUpdate',
      current: 0,
      total: totalFiles,
      status: 'Starting AI analysis...'
    });
    
    // Prepare batches for LLM processing
    const batches = createFileBatches(reviewState.files);
    console.log('[DEBUG] Created', batches.length, 'batches');
    console.log('[DEBUG] Batch sizes:', batches.map(b => b.length));
    
    let processedFiles = 0;
    
    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex];
      
      notifyPopup({
        action: 'progressUpdate',
        current: processedFiles,
        total: totalFiles,
        status: `Analyzing batch ${batchIndex + 1}/${batches.length}...`
      });
      
      try {
        const batchReview = await reviewFileBatch(batch);
        reviewState.fileReviews.push(batchReview);
        processedFiles += batch.length;
        
        notifyPopup({
          action: 'progressUpdate',
          current: processedFiles,
          total: totalFiles,
          status: `Completed batch ${batchIndex + 1}/${batches.length}`
        });
        
      } catch (error) {
        console.error(`Error reviewing batch ${batchIndex}:`, error);
        // Continue with other batches
        reviewState.fileReviews.push({
          error: error.message,
          files: batch.map(f => f.path)
        });
        processedFiles += batch.length;
      }
    }
    
    // Step 3: Generate aggregated report
    notifyPopup({
      action: 'progressUpdate',
      current: totalFiles,
      total: totalFiles,
      status: 'Generating final report...'
    });
    
    const finalReport = await generateFinalReport();
    
    // Step 4: Send completed report to popup
    notifyPopup({
      action: 'reviewComplete',
      report: finalReport
    });
    
    reviewState.inProgress = false;
    
  } catch (error) {
    console.error('Review execution error:', error);
    notifyPopup({
      action: 'reviewError',
      error: error.message
    });
    reviewState.inProgress = false;
  }
}

/**
 * Extract files from the current tab
 */
async function extractFilesFromTab() {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(
      reviewState.tabId,
      { action: 'extractFiles' },
      response => {
        if (chrome.runtime.lastError) {
          resolve({
            success: false,
            error: chrome.runtime.lastError.message
          });
        } else {
          resolve(response);
        }
      }
    );
  });
}

/**
 * Create batches of files for LLM processing
 * Groups files to stay within token limits
 */
function createFileBatches(files) {
  const batches = [];
  let currentBatch = [];
  let currentSize = 0;
  const maxSize = DEFAULT_CONFIG.maxChunkSize;
  
  for (const file of files) {
    // Skip files without diff content
    if (file.skipped) {
      continue;
    }
    
    // Estimate token count (rough approximation: 4 chars per token)
    const fileSize = estimateTokenCount(file);
    
    // If single file exceeds max, it gets its own batch
    if (fileSize > maxSize) {
      if (currentBatch.length > 0) {
        batches.push(currentBatch);
        currentBatch = [];
        currentSize = 0;
      }
      batches.push([file]);
      continue;
    }
    
    // Add to current batch or start new one
    if (currentSize + fileSize > maxSize) {
      batches.push(currentBatch);
      currentBatch = [file];
      currentSize = fileSize;
    } else {
      currentBatch.push(file);
      currentSize += fileSize;
    }
  }
  
  // Don't forget last batch
  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }
  
  // If no batches (all files skipped), return empty array
  return batches.length > 0 ? batches : [];
}

/**
 * Estimate token count for a file
 */
function estimateTokenCount(file) {
  const diff = file.diff || '';
  const path = file.path || '';
  // Rough estimate: 1 token ≈ 4 characters
  return Math.ceil((diff.length + path.length + 100) / 4);
}

/**
 * Review a batch of files using the LLM
 */
async function reviewFileBatch(files) {
  console.log('[DEBUG] ========== REVIEWING BATCH ==========');
  console.log('[DEBUG] Files in batch:', files.length);
  console.log('[DEBUG] File names:', files.map(f => f.path));
  console.log('[DEBUG] PR Info:', JSON.stringify(reviewState.prInfo, null, 2));
  
  const prompt = generateReviewPrompt(files, reviewState.prInfo);
  console.log('[DEBUG] Generated prompt length:', prompt.length, 'characters');
  console.log('[DEBUG] Prompt preview:', prompt.substring(0, 1000) + '...');
  
  const response = await callLLM(prompt);
  console.log('[DEBUG] LLM Response length:', response.length, 'characters');
  
  // Parse the LLM response
  const parsed = parseLLMResponse(response, files);
  console.log('[DEBUG] Parsed response:', JSON.stringify(parsed, null, 2).substring(0, 1000));
  console.log('[DEBUG] Issues found:', parsed.issues?.length || 0);
  
  return parsed;
}

/**
 * Call the LLM API
 * Supports both OpenAI and Azure OpenAI endpoints
 */
async function callLLM(userPrompt, retryCount = 0) {
  const { apiEndpoint, apiKey, modelName, maxTokens } = reviewState.settings;
  
  console.log('[DEBUG] ========== LLM API CALL ==========');
  console.log('[DEBUG] Endpoint:', apiEndpoint);
  console.log('[DEBUG] Model:', modelName);
  console.log('[DEBUG] Max Tokens:', maxTokens);
  console.log('[DEBUG] API Key configured:', apiKey ? `Yes (${apiKey.substring(0, 8)}...)` : 'NO!');
  console.log('[DEBUG] Prompt length:', userPrompt?.length || 0, 'characters');
  console.log('[DEBUG] Retry count:', retryCount);
  
  if (!apiKey) {
    console.error('[DEBUG] ERROR: API key not configured!');
    throw new Error('API key not configured');
  }
  
  if (!apiEndpoint) {
    console.error('[DEBUG] ERROR: API endpoint not configured!');
    throw new Error('API endpoint not configured');
  }
  
  // Detect if this is an Azure OpenAI endpoint
  const isAzure = apiEndpoint.includes('cognitiveservices.azure.com') || 
                  apiEndpoint.includes('openai.azure.com');
  
  console.log('[DEBUG] Provider detected:', isAzure ? 'Azure OpenAI' : 'OpenAI/Other');
  
  // Build headers based on provider
  const headers = {
    'Content-Type': 'application/json'
  };
  
  if (isAzure) {
    headers['api-key'] = apiKey;
  } else {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  
  // Build request body (Azure doesn't need model in body if it's in the URL)
  const body = {
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userPrompt }
    ],
    max_tokens: maxTokens || DEFAULT_CONFIG.maxTokensPerRequest,
    temperature: 0.3 // Lower temperature for more consistent reviews
  };
  
  // Only add model for non-Azure endpoints
  if (!isAzure) {
    body.model = modelName || 'gpt-4o';
  }
  
  console.log('[DEBUG] Request body (truncated):', JSON.stringify({
    ...body,
    messages: body.messages.map(m => ({
      role: m.role,
      content: m.content.substring(0, 200) + '...'
    }))
  }, null, 2));
  
  try {
    console.log('[DEBUG] Sending request to:', apiEndpoint);
    const startTime = Date.now();
    
    const response = await fetch(apiEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    });
    
    const elapsed = Date.now() - startTime;
    console.log('[DEBUG] Response received in', elapsed, 'ms');
    console.log('[DEBUG] Response status:', response.status, response.statusText);
    console.log('[DEBUG] Response headers:', Object.fromEntries(response.headers.entries()));
    
    if (!response.ok) {
      const errorText = await response.text();
      console.error('[DEBUG] ERROR Response body:', errorText);
      
      let errorData;
      try {
        errorData = JSON.parse(errorText);
      } catch (e) {
        errorData = { rawError: errorText };
      }
      
      const errorMessage = errorData.error?.message || 
                          errorData.message || 
                          `API error: ${response.status} ${response.statusText}`;
      console.error('[DEBUG] Parsed error:', errorMessage);
      throw new Error(errorMessage);
    }
    
    const data = await response.json();
    console.log('[DEBUG] Response data structure:', Object.keys(data));
    console.log('[DEBUG] Full response:', JSON.stringify(data, null, 2).substring(0, 1000) + '...');
    
    // Handle different response formats (OpenAI, Claude, etc.)
    const content = data.choices?.[0]?.message?.content ||
                   data.content?.[0]?.text ||
                   data.response ||
                   data.message;
    
    console.log('[DEBUG] Extracted content length:', content?.length || 0);
    console.log('[DEBUG] Content preview:', content?.substring(0, 500) || 'NO CONTENT!');
    
    if (!content) {
      console.error('[DEBUG] ERROR: Empty response from LLM!');
      console.error('[DEBUG] Full response was:', JSON.stringify(data));
      throw new Error('Empty response from LLM');
    }
    
    console.log('[DEBUG] ========== LLM CALL SUCCESS ==========');
    return content;
    
  } catch (error) {
    console.error('[DEBUG] ========== LLM CALL FAILED ==========');
    console.error('[DEBUG] Error type:', error.name);
    console.error('[DEBUG] Error message:', error.message);
    console.error('[DEBUG] Error stack:', error.stack);
    
    // Retry logic
    if (retryCount < DEFAULT_CONFIG.maxRetries) {
      console.log('[DEBUG] Retrying in', DEFAULT_CONFIG.retryDelay * (retryCount + 1), 'ms...');
      await sleep(DEFAULT_CONFIG.retryDelay * (retryCount + 1));
      return callLLM(userPrompt, retryCount + 1);
    }
    
    console.error('[DEBUG] Max retries exceeded, giving up');
    throw error;
  }
}

/**
 * Parse LLM response into structured data
 */
function parseLLMResponse(response, files) {
  try {
    // Try to extract JSON from the response
    const jsonMatch = response.match(/```json\s*([\s\S]*?)\s*```/) ||
                     response.match(/\{[\s\S]*"issues"[\s\S]*\}/);
    
    if (jsonMatch) {
      const jsonStr = jsonMatch[1] || jsonMatch[0];
      const parsed = JSON.parse(jsonStr);
      return {
        ...parsed,
        files: files.map(f => f.path),
        raw: response
      };
    }
    
    // Fallback: extract issues from text response
    return parseTextResponse(response, files);
    
  } catch (error) {
    console.error('Error parsing LLM response:', error);
    return {
      issues: [],
      summary: response.substring(0, 500),
      files: files.map(f => f.path),
      raw: response,
      parseError: true
    };
  }
}

/**
 * Parse text response when JSON parsing fails
 */
function parseTextResponse(response, files) {
  const issues = [];
  const lines = response.split('\n');
  
  let currentIssue = null;
  const severityKeywords = {
    'critical': 'critical',
    'high': 'high',
    'medium': 'medium',
    'low': 'low',
    'warning': 'medium',
    'error': 'high',
    'info': 'info',
    'suggestion': 'low'
  };
  
  for (const line of lines) {
    const lowerLine = line.toLowerCase();
    
    // Check for severity indicators
    for (const [keyword, severity] of Object.entries(severityKeywords)) {
      if (lowerLine.includes(keyword) && (line.includes(':') || line.includes('-'))) {
        if (currentIssue) {
          issues.push(currentIssue);
        }
        
        currentIssue = {
          severity,
          title: line.replace(/^[\s\-\*•]+/, '').trim(),
          description: '',
          file: files[0]?.path || 'Unknown',
          type: categorizeIssue(line)
        };
        break;
      }
    }
    
    // Add to current issue description
    if (currentIssue && !Object.keys(severityKeywords).some(k => lowerLine.includes(k))) {
      currentIssue.description += (currentIssue.description ? '\n' : '') + line;
    }
  }
  
  if (currentIssue) {
    issues.push(currentIssue);
  }
  
  return {
    issues,
    summary: response.substring(0, 500),
    files: files.map(f => f.path),
    raw: response
  };
}

/**
 * Categorize issue based on content
 */
function categorizeIssue(text) {
  const lower = text.toLowerCase();
  
  if (lower.includes('security') || lower.includes('vulnerab') || lower.includes('injection') || lower.includes('xss')) {
    return 'Security';
  }
  if (lower.includes('performance') || lower.includes('slow') || lower.includes('optimization')) {
    return 'Performance';
  }
  if (lower.includes('bug') || lower.includes('error') || lower.includes('incorrect') || lower.includes('wrong')) {
    return 'Bug';
  }
  if (lower.includes('test') || lower.includes('coverage')) {
    return 'Testing';
  }
  if (lower.includes('style') || lower.includes('formatting') || lower.includes('naming')) {
    return 'Style';
  }
  if (lower.includes('maintain') || lower.includes('readab') || lower.includes('complex')) {
    return 'Maintainability';
  }
  if (lower.includes('design') || lower.includes('architecture') || lower.includes('pattern')) {
    return 'Design';
  }
  
  return 'General';
}

/**
 * Generate the final aggregated report
 */
async function generateFinalReport() {
  // Collect all issues from file reviews
  const allIssues = [];
  const fileResults = [];
  
  for (const review of reviewState.fileReviews) {
    if (review.issues) {
      allIssues.push(...review.issues);
    }
    
    if (review.files) {
      review.files.forEach(f => {
        const existingFile = fileResults.find(fr => fr.name === f);
        if (!existingFile) {
          fileResults.push({
            name: f,
            language: reviewState.files.find(file => file.path === f)?.language || 'Unknown',
            issueCount: review.issues?.filter(i => i.file === f).length || 0
          });
        }
      });
    }
  }
  
  // Count severities
  const severityCounts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0
  };
  
  allIssues.forEach(issue => {
    const severity = (issue.severity || 'info').toLowerCase();
    if (severityCounts.hasOwnProperty(severity)) {
      severityCounts[severity]++;
    }
  });
  
  // Calculate risk level
  const riskLevel = calculateRiskLevel(severityCounts);
  
  // Generate executive summary using LLM if we have reviews
  let executiveSummary = 'Code review completed.';
  let recommendations = [];
  
  if (reviewState.fileReviews.length > 0 && allIssues.length > 0) {
    try {
      const summaryPrompt = generateAggregationPrompt(
        reviewState.prInfo,
        allIssues,
        severityCounts
      );
      
      const summaryResponse = await callLLM(summaryPrompt);
      const parsed = parseSummaryResponse(summaryResponse);
      
      executiveSummary = parsed.summary || executiveSummary;
      recommendations = parsed.recommendations || [];
      
    } catch (error) {
      console.error('Error generating summary:', error);
      executiveSummary = generateBasicSummary(allIssues, severityCounts);
      recommendations = generateBasicRecommendations(severityCounts);
    }
  } else {
    executiveSummary = reviewState.files.length > 0
      ? 'No significant issues found in the reviewed code. The PR appears to be in good shape.'
      : 'Unable to extract code from the PR for review.';
  }
  
  return {
    prInfo: reviewState.prInfo,
    timestamp: new Date().toISOString(),
    riskLevel,
    severityCounts,
    executiveSummary,
    recommendations,
    issues: allIssues.map(issue => ({
      ...issue,
      title: issue.title || 'Untitled Issue',
      severity: issue.severity || 'info',
      file: issue.file || 'Unknown',
      type: issue.type || 'General',
      description: issue.description || ''
    })),
    files: fileResults.length > 0 ? fileResults : reviewState.files.map(f => ({
      name: f.path,
      language: f.language,
      issueCount: 0
    })),
    rawReviews: reviewState.fileReviews
  };
}

/**
 * Parse summary response from LLM
 */
function parseSummaryResponse(response) {
  try {
    // Try JSON extraction
    const jsonMatch = response.match(/```json\s*([\s\S]*?)\s*```/) ||
                     response.match(/\{[\s\S]*"summary"[\s\S]*\}/);
    
    if (jsonMatch) {
      const jsonStr = jsonMatch[1] || jsonMatch[0];
      return JSON.parse(jsonStr);
    }
    
    // Text parsing fallback
    const lines = response.split('\n');
    const summary = lines.filter(l => l.trim() && !l.startsWith('-') && !l.startsWith('•')).slice(0, 3).join(' ');
    const recommendations = [];
    
    let inRecommendations = false;
    for (const line of lines) {
      if (line.toLowerCase().includes('recommendation')) {
        inRecommendations = true;
        continue;
      }
      
      if (inRecommendations && (line.startsWith('-') || line.startsWith('•') || line.match(/^\d+\./))) {
        const text = line.replace(/^[\s\-\*•\d.]+/, '').trim();
        if (text) {
          recommendations.push({
            text,
            priority: line.toLowerCase().includes('must') ? 'must' :
                     line.toLowerCase().includes('should') ? 'should' : 'consider'
          });
        }
      }
    }
    
    return { summary: summary || response.substring(0, 300), recommendations };
    
  } catch (error) {
    return { summary: response.substring(0, 300), recommendations: [] };
  }
}

/**
 * Calculate overall risk level
 */
function calculateRiskLevel(severityCounts) {
  if (severityCounts.critical > 0) return 'critical';
  if (severityCounts.high > 2) return 'high';
  if (severityCounts.high > 0 || severityCounts.medium > 5) return 'medium';
  return 'low';
}

/**
 * Generate basic summary without LLM
 */
function generateBasicSummary(issues, severityCounts) {
  const total = issues.length;
  const critical = severityCounts.critical;
  const high = severityCounts.high;
  
  if (total === 0) {
    return 'No issues were found during the automated code review. The code changes appear to follow good practices.';
  }
  
  let summary = `The automated review found ${total} issue${total !== 1 ? 's' : ''} in this pull request. `;
  
  if (critical > 0) {
    summary += `There ${critical === 1 ? 'is' : 'are'} ${critical} critical issue${critical !== 1 ? 's' : ''} that should be addressed before merging. `;
  }
  
  if (high > 0) {
    summary += `${high} high-severity issue${high !== 1 ? 's were' : ' was'} identified that warrant attention. `;
  }
  
  return summary;
}

/**
 * Generate basic recommendations without LLM
 */
function generateBasicRecommendations(severityCounts) {
  const recommendations = [];
  
  if (severityCounts.critical > 0) {
    recommendations.push({
      text: 'Address all critical issues before merging this PR',
      priority: 'must'
    });
  }
  
  if (severityCounts.high > 0) {
    recommendations.push({
      text: 'Review and fix high-severity issues to improve code quality',
      priority: 'should'
    });
  }
  
  if (severityCounts.medium > 0) {
    recommendations.push({
      text: 'Consider addressing medium-severity issues for better maintainability',
      priority: 'consider'
    });
  }
  
  if (severityCounts.critical === 0 && severityCounts.high === 0) {
    recommendations.push({
      text: 'The PR looks good overall - consider a final manual review before merging',
      priority: 'consider'
    });
  }
  
  return recommendations;
}

/**
 * Cancel the current review
 */
function cancelReview() {
  reviewState.inProgress = false;
  reviewState.files = [];
  reviewState.fileReviews = [];
}

/**
 * Send message to popup
 */
function notifyPopup(message) {
  chrome.runtime.sendMessage(message).catch(() => {
    // Popup might be closed, ignore error
  });
}

/**
 * Utility: sleep
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Handle extension icon click - open persistent panel window
 */
chrome.action.onClicked.addListener(async (tab) => {
  // Build URL with current tab info
  const windowUrl = chrome.runtime.getURL('panel.html') + 
    `?tabUrl=${encodeURIComponent(tab.url || '')}&tabId=${tab.id}`;
  
  // Check if a panel window is already open
  const existingWindows = await chrome.windows.getAll({ windowTypes: ['popup'] });
  
  for (const win of existingWindows) {
    try {
      const tabs = await chrome.tabs.query({ windowId: win.id });
      const panelTab = tabs.find(t => t.url && t.url.includes('panel.html'));
      
      if (panelTab) {
        // Update existing panel with new tab info and focus it
        await chrome.tabs.update(panelTab.id, { url: windowUrl });
        await chrome.windows.update(win.id, { focused: true });
        return;
      }
    } catch (e) {
      // Window might be closed, continue
    }
  }
  
  // Create new panel window
  chrome.windows.create({
    url: windowUrl,
    type: 'popup',
    width: 520,
    height: 700,
    focused: true
  });
});

// Log service worker startup
console.log('[PR Code Review AI] Background service worker started');
