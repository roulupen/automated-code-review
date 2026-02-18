/**
 * PR Code Review AI - Panel Script (Persistent Window Version)
 * Similar to popup.js but designed to work in a separate window
 */

// DOM Elements
const elements = {
  // Panels
  notPrMessage: document.getElementById('notPrMessage'),
  reviewPanel: document.getElementById('reviewPanel'),
  settingsPanel: document.getElementById('settingsPanel'),
  mainContent: document.getElementById('mainContent'),
  
  // Status
  statusBadge: document.getElementById('statusBadge'),
  prTitle: document.getElementById('prTitle'),
  prAuthor: document.getElementById('prAuthor'),
  prFiles: document.getElementById('prFiles'),
  prChanges: document.getElementById('prChanges'),
  
  // Actions
  startReviewBtn: document.getElementById('startReviewBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  
  // Progress
  progressSection: document.getElementById('progressSection'),
  progressBar: document.getElementById('progressBar'),
  progressCount: document.getElementById('progressCount'),
  progressStatus: document.getElementById('progressStatus'),
  
  // Error
  errorMessage: document.getElementById('errorMessage'),
  errorText: document.getElementById('errorText'),
  
  // Report
  reportSection: document.getElementById('reportSection'),
  actionSection: document.getElementById('actionSection'),
  riskScore: document.getElementById('riskScore'),
  criticalCount: document.getElementById('criticalCount'),
  highCount: document.getElementById('highCount'),
  mediumCount: document.getElementById('mediumCount'),
  lowCount: document.getElementById('lowCount'),
  executiveSummary: document.getElementById('executiveSummary'),
  recommendationsList: document.getElementById('recommendationsList'),
  issuesList: document.getElementById('issuesList'),
  issuesCount: document.getElementById('issuesCount'),
  filesList: document.getElementById('filesList'),
  filesCount: document.getElementById('filesCount'),
  
  // Export
  exportMdBtn: document.getElementById('exportMdBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  
  // Settings
  apiEndpoint: document.getElementById('apiEndpoint'),
  apiKey: document.getElementById('apiKey'),
  modelName: document.getElementById('modelName'),
  maxTokens: document.getElementById('maxTokens'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  backBtn: document.getElementById('backBtn'),
  
  // Tabs
  tabs: document.querySelectorAll('.tab'),
  summaryTab: document.getElementById('summaryTab'),
  issuesTab: document.getElementById('issuesTab'),
  filesTab: document.getElementById('filesTab')
};

// State
let currentState = {
  isPrPage: false,
  prInfo: null,
  reviewInProgress: false,
  reviewReport: null,
  currentTab: null,
  tabId: null,
  tabUrl: null
};

/**
 * Initialize the panel
 */
async function init() {
  // Get tab info from URL parameters
  const urlParams = new URLSearchParams(window.location.search);
  currentState.tabUrl = urlParams.get('tabUrl') || '';
  currentState.tabId = parseInt(urlParams.get('tabId'), 10) || null;
  
  await loadSettings();
  await detectPrPage();
  setupEventListeners();
  setupMessageListener();
}

/**
 * Load saved settings from chrome.storage
 */
async function loadSettings() {
  try {
    const settings = await chrome.storage.local.get([
      'apiEndpoint',
      'apiKey',
      'modelName',
      'maxTokens'
    ]);
    
    elements.apiEndpoint.value = settings.apiEndpoint || 'https://api.openai.com/v1/chat/completions';
    elements.apiKey.value = settings.apiKey || '';
    elements.modelName.value = settings.modelName || 'gpt-4o';
    elements.maxTokens.value = settings.maxTokens || 4096;
  } catch (error) {
    console.error('Failed to load settings:', error);
  }
}

/**
 * Save settings to chrome.storage
 */
async function saveSettings() {
  try {
    await chrome.storage.local.set({
      apiEndpoint: elements.apiEndpoint.value,
      apiKey: elements.apiKey.value,
      modelName: elements.modelName.value,
      maxTokens: parseInt(elements.maxTokens.value, 10)
    });
    
    showNotification('Settings saved successfully!');
    showReviewPanel();
  } catch (error) {
    console.error('Failed to save settings:', error);
    showError('Failed to save settings');
  }
}

/**
 * Detect if current tab is a GitHub PR page
 */
async function detectPrPage() {
  try {
    // If we have a tab ID from params, use that tab
    let tab;
    
    if (currentState.tabId) {
      try {
        tab = await chrome.tabs.get(currentState.tabId);
      } catch (e) {
        // Tab might be closed, try to find the PR tab
        console.log('Original tab not found, searching for PR tabs');
      }
    }
    
    // If no tab from params, try to find the active tab or a PR tab
    if (!tab) {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: false });
      // Find a tab that looks like a PR
      tab = tabs.find(t => t.url && t.url.includes('/pull/')) || tabs[0];
    }
    
    if (!tab) {
      // Last resort: query all tabs for a PR
      const allTabs = await chrome.tabs.query({});
      tab = allTabs.find(t => t.url && t.url.includes('/pull/'));
    }
    
    currentState.currentTab = tab;
    
    if (!tab?.url) {
      showNotPrMessage();
      return;
    }
    
    // Check if URL matches GitHub PR pattern (supports GitHub.com and GitHub Enterprise)
    const prPattern = /^https:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/(\d+)/;
    const match = tab.url.match(prPattern);
    const isGitHubLike = match && tab.url.includes('/pull/');
    
    if (!match || !isGitHubLike) {
      showNotPrMessage();
      return;
    }
    
    currentState.isPrPage = true;
    currentState.gitHost = match[1];
    showReviewPanel();
    updateStatus('detecting', 'Analyzing PR...');
    
    // Inject content script and get PR info
    await injectContentScript(tab.id);
    
    // Request PR info from content script
    const response = await sendMessageToContentScript(tab.id, { action: 'getPrInfo' });
    
    if (response?.success) {
      currentState.prInfo = response.data;
      displayPrInfo(response.data);
      updateStatus('ready', 'Ready to review');
      elements.startReviewBtn.disabled = false;
    } else {
      throw new Error(response?.error || 'Failed to get PR info');
    }
  } catch (error) {
    console.error('Error detecting PR:', error);
    showError(`Failed to analyze PR: ${error.message}`);
    updateStatus('error', 'Detection failed');
  }
}

/**
 * Inject content script if not already present
 */
async function injectContentScript(tabId) {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { action: 'ping' }).catch(() => null);
    
    if (response?.pong) {
      return;
    }
    
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content_script.js']
    });
    
    await new Promise(resolve => setTimeout(resolve, 100));
  } catch (error) {
    console.error('Failed to inject content script:', error);
    throw new Error('Failed to initialize extension on this page');
  }
}

/**
 * Send message to content script
 */
async function sendMessageToContentScript(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, response => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

/**
 * Display PR information in the UI
 */
function displayPrInfo(prInfo) {
  elements.prTitle.textContent = prInfo.title || 'Unknown PR';
  elements.prAuthor.textContent = `👤 ${prInfo.author || 'Unknown'}`;
  elements.prFiles.textContent = `📄 ${prInfo.fileCount || 0} files`;
  elements.prChanges.textContent = `±${prInfo.additions + prInfo.deletions || 0} changes`;
}

/**
 * Start the code review process
 */
async function startReview() {
  if (currentState.reviewInProgress) return;
  
  const apiKey = elements.apiKey.value;
  if (!apiKey) {
    showError('Please configure your API key in settings');
    return;
  }
  
  currentState.reviewInProgress = true;
  elements.startReviewBtn.disabled = true;
  elements.progressSection.classList.add('active');
  elements.actionSection.classList.add('hidden');
  hideError();
  
  try {
    updateProgress(0, 0, 'Starting code extraction...');
    
    const response = await chrome.runtime.sendMessage({
      action: 'startReview',
      tabId: currentState.currentTab.id,
      prInfo: currentState.prInfo,
      settings: {
        apiEndpoint: elements.apiEndpoint.value,
        apiKey: elements.apiKey.value,
        modelName: elements.modelName.value,
        maxTokens: parseInt(elements.maxTokens.value, 10)
      }
    });
    
    if (!response?.success) {
      throw new Error(response?.error || 'Review failed to start');
    }
  } catch (error) {
    console.error('Review failed:', error);
    showError(`Review failed: ${error.message}`);
    resetReviewState();
  }
}

/**
 * Update progress indicator
 */
function updateProgress(current, total, status) {
  const percentage = total > 0 ? Math.round((current / total) * 100) : 0;
  elements.progressBar.style.width = `${percentage}%`;
  elements.progressCount.textContent = `${current} / ${total} files`;
  elements.progressStatus.innerHTML = `<div class="spinner"></div><span>${status}</span>`;
}

/**
 * Display the review report
 */
function displayReport(report) {
  currentState.reviewReport = report;
  
  elements.progressSection.classList.remove('active');
  elements.reportSection.classList.add('active');
  
  const severityCounts = report.severityCounts || {};
  elements.criticalCount.textContent = severityCounts.critical || 0;
  elements.highCount.textContent = severityCounts.high || 0;
  elements.mediumCount.textContent = severityCounts.medium || 0;
  elements.lowCount.textContent = severityCounts.low || 0;
  
  const riskLevel = report.riskLevel || 'low';
  const riskLabels = {
    low: '✅ Low Risk',
    medium: '⚡ Medium Risk',
    high: '⚠️ High Risk',
    critical: '🚨 Critical Risk'
  };
  elements.riskScore.textContent = riskLabels[riskLevel];
  elements.riskScore.className = `risk-score ${riskLevel}`;
  
  elements.executiveSummary.textContent = report.executiveSummary || 'No summary available.';
  
  populateRecommendations(report.recommendations || []);
  populateIssues(report.issues || []);
  populateFiles(report.files || []);
  
  currentState.reviewInProgress = false;
}

/**
 * Populate recommendations list
 */
function populateRecommendations(recommendations) {
  elements.recommendationsList.innerHTML = '';
  
  if (recommendations.length === 0) {
    elements.recommendationsList.innerHTML = '<p style="color: var(--text-muted); font-size: 12px;">No specific recommendations.</p>';
    return;
  }
  
  recommendations.slice(0, 5).forEach(rec => {
    const priority = rec.priority || 'consider';
    const icons = { must: '!', should: '▲', consider: '•' };
    
    const item = document.createElement('div');
    item.className = 'recommendation-item';
    item.innerHTML = `
      <span class="recommendation-icon ${priority}">${icons[priority] || '•'}</span>
      <span class="recommendation-text">${escapeHtml(rec.text)}</span>
    `;
    elements.recommendationsList.appendChild(item);
  });
}

/**
 * Populate issues list with expandable code snippets
 */
function populateIssues(issues) {
  elements.issuesList.innerHTML = '';
  elements.issuesCount.textContent = issues.length;
  
  if (issues.length === 0) {
    elements.issuesList.innerHTML = '<p style="padding: 16px; color: var(--text-muted); font-size: 12px;">No issues found. Great job! 🎉</p>';
    return;
  }
  
  issues.forEach((issue, index) => {
    const item = document.createElement('div');
    item.className = 'issue-item';
    item.id = `issue-${index}`;
    
    const hasCodeSnippet = issue.codeSnippet || issue.suggestedFix;
    const lineInfo = issue.line ? `<span class="line-number">Line ${issue.line}</span>` : '';
    
    const hasCodeBlocks = issue.codeSnippet || issue.suggestedFix;
    const languageBadge = issue.language ? `<span class="issue-language">${escapeHtml(issue.language)}</span>` : '';
    const langSpecificBadge = issue.languageSpecific === true || issue.languageSpecific === 'true' 
      ? '<span class="language-specific-badge">Lang-Specific</span>' : '';
    
    item.innerHTML = `
      <div class="issue-header">
        <span class="severity-indicator ${issue.severity || 'info'}"></span>
        <span class="issue-title">${escapeHtml(issue.title)}</span>
        ${langSpecificBadge}
        ${hasCodeSnippet ? '<span class="expand-icon">▼</span>' : ''}
      </div>
      <div class="issue-meta">
        <span class="issue-file">${escapeHtml(issue.file || 'Unknown')}</span>
        ${lineInfo}
        ${languageBadge}
        <span class="issue-type">${escapeHtml(issue.type || 'General')}</span>
      </div>
      ${hasCodeSnippet ? `
        <div class="issue-details">
          ${issue.description ? `<div class="issue-description">${escapeHtml(issue.description)}</div>` : ''}
          
          ${hasCodeBlocks ? '<div class="code-blocks-container">' : ''}
          
          ${issue.codeSnippet ? `
            <div class="code-block-container">
              <div class="code-block-label problem">❌ Problematic Code:</div>
              <pre class="code-block problem">${escapeHtml(issue.codeSnippet)}</pre>
            </div>
          ` : ''}
          
          ${issue.suggestedFix ? `
            <div class="code-block-container">
              <div class="code-block-label fix">✅ Suggested Fix:</div>
              <pre class="code-block fix">${escapeHtml(issue.suggestedFix)}</pre>
            </div>
          ` : ''}
          
          ${hasCodeBlocks ? '</div>' : ''}
          
          ${issue.suggestion ? `
            <div class="issue-suggestion">💡 ${escapeHtml(issue.suggestion)}</div>
          ` : ''}
          
          <button class="btn-goto-line" data-file="${escapeHtml(issue.file || '')}" data-line="${issue.line || ''}">
            📍 Go to this location in PR
          </button>
        </div>
      ` : ''}
    `;
    
    // Toggle expand on click (but not when clicking the goto button)
    item.addEventListener('click', (e) => {
      // Don't toggle if clicking the goto button
      if (e.target.classList.contains('btn-goto-line')) {
        return;
      }
      
      if (hasCodeSnippet) {
        item.classList.toggle('expanded');
      } else {
        showIssueDetails(issue);
      }
    });
    
    // Handle goto button click
    const gotoBtn = item.querySelector('.btn-goto-line');
    if (gotoBtn) {
      gotoBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const file = gotoBtn.getAttribute('data-file');
        const line = gotoBtn.getAttribute('data-line');
        navigateToLineInPR(file, line);
      });
    }
    
    elements.issuesList.appendChild(item);
  });
}

/**
 * Navigate to a specific file and line in the PR
 */
async function navigateToLineInPR(filePath, lineNumber) {
  if (!filePath) {
    alert('No file path available for this issue');
    return;
  }
  
  try {
    // Get the PR tab
    const tabId = currentState.currentTab?.id;
    if (!tabId) {
      alert('Cannot find the PR tab. Please make sure it is still open.');
      return;
    }
    
    // Send message to content script to navigate to the file/line
    chrome.tabs.sendMessage(tabId, {
      action: 'navigateToLine',
      filePath: filePath,
      lineNumber: lineNumber
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error('Navigation error:', chrome.runtime.lastError);
        // Fallback: just focus the tab
        chrome.tabs.update(tabId, { active: true });
        chrome.windows.update(currentState.currentTab.windowId, { focused: true });
      }
    });
    
    // Focus the PR tab
    chrome.tabs.update(tabId, { active: true });
    if (currentState.currentTab?.windowId) {
      chrome.windows.update(currentState.currentTab.windowId, { focused: true });
    }
    
  } catch (error) {
    console.error('Error navigating to line:', error);
    alert('Error navigating to line: ' + error.message);
  }
}

/**
 * Populate files list
 */
function populateFiles(files) {
  elements.filesList.innerHTML = '';
  elements.filesCount.textContent = files.length;
  
  if (files.length === 0) {
    elements.filesList.innerHTML = '<p style="padding: 16px; color: var(--text-muted); font-size: 12px;">No files analyzed.</p>';
    return;
  }
  
  files.forEach(file => {
    const issueCount = file.issueCount || 0;
    const statusIcon = issueCount > 0 ? '⚠️' : '✅';
    
    const item = document.createElement('div');
    item.className = 'issue-item';
    item.innerHTML = `
      <div class="issue-header">
        <span class="issue-title">${statusIcon} ${escapeHtml(file.name)}</span>
      </div>
      <div class="issue-meta">
        <span class="issue-type">${escapeHtml(file.language || 'Unknown')}</span>
        <span class="issue-file">${issueCount} issue${issueCount !== 1 ? 's' : ''}</span>
      </div>
    `;
    elements.filesList.appendChild(item);
  });
}

/**
 * Show issue details
 */
function showIssueDetails(issue) {
  alert(`${issue.title}\n\nFile: ${issue.file}\nSeverity: ${issue.severity}\n\n${issue.description || 'No additional details.'}`);
}

/**
 * Export report as Markdown
 */
function exportMarkdown() {
  if (!currentState.reviewReport) return;
  
  const report = currentState.reviewReport;
  const md = generateMarkdownReport(report);
  
  downloadFile(md, `pr-review-${Date.now()}.md`, 'text/markdown');
}

/**
 * Export report as JSON
 */
function exportJson() {
  if (!currentState.reviewReport) return;
  
  const json = JSON.stringify(currentState.reviewReport, null, 2);
  downloadFile(json, `pr-review-${Date.now()}.json`, 'application/json');
}

/**
 * Generate Markdown report
 */
function generateMarkdownReport(report) {
  const sections = [];
  
  sections.push(`# Code Review Report`);
  sections.push(`\n**PR:** ${currentState.prInfo?.title || 'Unknown'}`);
  sections.push(`**Author:** ${currentState.prInfo?.author || 'Unknown'}`);
  sections.push(`**Risk Level:** ${report.riskLevel || 'Unknown'}`);
  sections.push(`**Generated:** ${new Date().toISOString()}`);
  
  sections.push(`\n## Executive Summary\n`);
  sections.push(report.executiveSummary || 'No summary available.');
  
  sections.push(`\n## Issue Summary\n`);
  sections.push(`| Severity | Count |`);
  sections.push(`|----------|-------|`);
  sections.push(`| Critical | ${report.severityCounts?.critical || 0} |`);
  sections.push(`| High | ${report.severityCounts?.high || 0} |`);
  sections.push(`| Medium | ${report.severityCounts?.medium || 0} |`);
  sections.push(`| Low | ${report.severityCounts?.low || 0} |`);
  
  if (report.issues?.length > 0) {
    sections.push(`\n## Issues\n`);
    report.issues.forEach((issue, i) => {
      sections.push(`### ${i + 1}. ${issue.title}`);
      sections.push(`- **Severity:** ${issue.severity}`);
      sections.push(`- **File:** \`${issue.file}\`${issue.line ? ` (Line ${issue.line})` : ''}`);
      sections.push(`- **Type:** ${issue.type}`);
      
      if (issue.description) {
        sections.push(`\n${issue.description}`);
      }
      
      if (issue.codeSnippet) {
        sections.push(`\n**Problematic Code:**`);
        sections.push('```');
        sections.push(issue.codeSnippet);
        sections.push('```');
      }
      
      if (issue.suggestedFix) {
        sections.push(`\n**Suggested Fix:**`);
        sections.push('```');
        sections.push(issue.suggestedFix);
        sections.push('```');
      }
      
      if (issue.suggestion) {
        sections.push(`\n> 💡 ${issue.suggestion}`);
      }
      
      sections.push('');
    });
  }
  
  if (report.recommendations?.length > 0) {
    sections.push(`\n## Recommendations\n`);
    report.recommendations.forEach(rec => {
      const priorityMap = { must: '🔴', should: '🟡', consider: '🔵' };
      sections.push(`- ${priorityMap[rec.priority] || '•'} ${rec.text}`);
    });
  }
  
  return sections.join('\n');
}

/**
 * Download a file
 */
function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  
  URL.revokeObjectURL(url);
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
  elements.startReviewBtn.addEventListener('click', startReview);
  elements.settingsBtn.addEventListener('click', showSettingsPanel);
  elements.saveSettingsBtn.addEventListener('click', saveSettings);
  elements.backBtn.addEventListener('click', showReviewPanel);
  elements.exportMdBtn.addEventListener('click', exportMarkdown);
  elements.exportJsonBtn.addEventListener('click', exportJson);
  
  // Test connection button
  const testBtn = document.getElementById('testConnectionBtn');
  if (testBtn) {
    testBtn.addEventListener('click', testLLMConnection);
  }
  
  elements.tabs.forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });
}

/**
 * Test LLM Connection with detailed debug output
 */
async function testLLMConnection() {
  const debugOutput = document.getElementById('debugOutput');
  const testBtn = document.getElementById('testConnectionBtn');
  
  if (!debugOutput) return;
  
  debugOutput.style.display = 'block';
  debugOutput.textContent = '';
  
  const log = (msg) => {
    debugOutput.textContent += msg + '\n';
    debugOutput.scrollTop = debugOutput.scrollHeight;
    console.log('[TEST]', msg);
  };
  
  testBtn.disabled = true;
  testBtn.textContent = '⏳ Testing...';
  
  const apiEndpoint = elements.apiEndpoint.value.trim();
  const apiKey = elements.apiKey.value.trim();
  const modelName = elements.modelName.value.trim();
  const maxTokens = parseInt(elements.maxTokens.value, 10) || 4096;
  
  log('========== LLM CONNECTION TEST ==========');
  log(`Timestamp: ${new Date().toISOString()}`);
  log(`Endpoint: ${apiEndpoint}`);
  log(`API Key: ${apiKey ? apiKey.substring(0, 8) + '...' : 'NOT SET!'}`);
  log(`Model: ${modelName || 'default'}`);
  log(`Max Tokens: ${maxTokens}`);
  
  if (!apiEndpoint) {
    log('❌ ERROR: No API endpoint configured!');
    testBtn.disabled = false;
    testBtn.textContent = '🧪 Test LLM Connection';
    return;
  }
  
  if (!apiKey) {
    log('❌ ERROR: No API key configured!');
    testBtn.disabled = false;
    testBtn.textContent = '🧪 Test LLM Connection';
    return;
  }
  
  // Detect provider
  const isAzure = apiEndpoint.includes('cognitiveservices.azure.com') || 
                  apiEndpoint.includes('openai.azure.com');
  log(`Provider: ${isAzure ? 'Azure OpenAI' : 'OpenAI/Other'}`);
  
  // Build request
  const headers = {
    'Content-Type': 'application/json'
  };
  
  if (isAzure) {
    headers['api-key'] = apiKey;
    log('Using Azure authentication (api-key header)');
  } else {
    headers['Authorization'] = `Bearer ${apiKey}`;
    log('Using Bearer token authentication');
  }
  
  const testPrompt = 'Respond with exactly: "Connection successful! Ready for code review."';
  
  const body = {
    messages: [
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'user', content: testPrompt }
    ],
    max_tokens: 50,
    temperature: 0
  };
  
  if (!isAzure && modelName) {
    body.model = modelName;
  }
  
  log('');
  log('Sending test request...');
  log(`Request body: ${JSON.stringify(body, null, 2)}`);
  
  try {
    const startTime = Date.now();
    const response = await fetch(apiEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    });
    const elapsed = Date.now() - startTime;
    
    log('');
    log(`Response received in ${elapsed}ms`);
    log(`Status: ${response.status} ${response.statusText}`);
    
    const responseText = await response.text();
    log(`Response body: ${responseText.substring(0, 1000)}`);
    
    if (!response.ok) {
      log('');
      log(`❌ ERROR: HTTP ${response.status}`);
      try {
        const errorJson = JSON.parse(responseText);
        log(`Error details: ${JSON.stringify(errorJson, null, 2)}`);
      } catch (e) {
        log(`Raw error: ${responseText}`);
      }
      testBtn.disabled = false;
      testBtn.textContent = '🧪 Test LLM Connection';
      return;
    }
    
    let data;
    try {
      data = JSON.parse(responseText);
    } catch (e) {
      log(`❌ ERROR: Failed to parse JSON response`);
      testBtn.disabled = false;
      testBtn.textContent = '🧪 Test LLM Connection';
      return;
    }
    
    log('');
    log('Parsed response structure:');
    log(`- choices: ${data.choices ? 'present' : 'missing'}`);
    log(`- choices[0].message: ${data.choices?.[0]?.message ? 'present' : 'missing'}`);
    log(`- choices[0].message.content: ${data.choices?.[0]?.message?.content ? 'present' : 'missing'}`);
    
    const content = data.choices?.[0]?.message?.content ||
                   data.content?.[0]?.text ||
                   data.response ||
                   data.message;
    
    if (content) {
      log('');
      log('✅ SUCCESS! LLM Response:');
      log(`"${content}"`);
      log('');
      log('========== TEST PASSED ==========');
      log('The extension should be able to perform code reviews.');
    } else {
      log('');
      log('❌ ERROR: No content in response');
      log('Full response:', JSON.stringify(data, null, 2));
    }
    
  } catch (error) {
    log('');
    log(`❌ NETWORK ERROR: ${error.message}`);
    log(`Error type: ${error.name}`);
    log('');
    log('Possible causes:');
    log('- Invalid endpoint URL');
    log('- Network connectivity issues');
    log('- CORS restrictions');
    log('- Firewall blocking the request');
  }
  
  testBtn.disabled = false;
  testBtn.textContent = '🧪 Test LLM Connection';
}

/**
 * Setup message listener for background script updates
 */
function setupMessageListener() {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.action) {
      case 'progressUpdate':
        updateProgress(message.current, message.total, message.status);
        break;
      
      case 'reviewComplete':
        displayReport(message.report);
        break;
      
      case 'reviewError':
        showError(message.error);
        resetReviewState();
        break;
    }
    
    sendResponse({ received: true });
  });
}

/**
 * Switch between tabs
 */
function switchTab(tabName) {
  elements.tabs.forEach(tab => {
    tab.classList.toggle('active', tab.dataset.tab === tabName);
  });
  
  elements.summaryTab.classList.toggle('hidden', tabName !== 'summary');
  elements.issuesTab.classList.toggle('hidden', tabName !== 'issues');
  elements.filesTab.classList.toggle('hidden', tabName !== 'files');
}

/**
 * UI Helper Functions
 */
function showNotPrMessage() {
  elements.notPrMessage.classList.remove('hidden');
  elements.reviewPanel.classList.add('hidden');
  elements.settingsPanel.classList.remove('active');
}

function showReviewPanel() {
  elements.notPrMessage.classList.add('hidden');
  elements.reviewPanel.classList.remove('hidden');
  elements.settingsPanel.classList.remove('active');
}

function showSettingsPanel() {
  elements.settingsPanel.classList.add('active');
  elements.reviewPanel.classList.add('hidden');
}

function updateStatus(status, text) {
  const statusClasses = ['detecting', 'ready', 'error', 'reviewing'];
  statusClasses.forEach(cls => elements.statusBadge.classList.remove(cls));
  elements.statusBadge.classList.add(status);
  
  const icons = {
    detecting: '<div class="spinner"></div>',
    ready: '✅',
    error: '❌',
    reviewing: '<div class="spinner"></div>'
  };
  
  elements.statusBadge.innerHTML = `${icons[status] || ''} ${text}`;
}

function showError(message) {
  elements.errorMessage.classList.add('active');
  elements.errorText.textContent = message;
}

function hideError() {
  elements.errorMessage.classList.remove('active');
}

function resetReviewState() {
  currentState.reviewInProgress = false;
  elements.startReviewBtn.disabled = false;
  elements.progressSection.classList.remove('active');
  elements.actionSection.classList.remove('hidden');
}

function showNotification(message) {
  console.log('Notification:', message);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Initialize panel when DOM is ready
document.addEventListener('DOMContentLoaded', init);
