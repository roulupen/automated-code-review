/**
 * PR Code Review AI - Popup Script
 * Handles UI interactions and communication with background service worker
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
  popoutBtn: document.getElementById('popoutBtn'),
  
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
  currentTab: null
};

/**
 * Initialize the popup
 */
async function init() {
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
 * Supports github.com and GitHub Enterprise instances
 */
async function detectPrPage() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentState.currentTab = tab;
    
    if (!tab?.url) {
      showNotPrMessage();
      return;
    }
    
    // Check if URL matches GitHub PR pattern (supports GitHub.com and GitHub Enterprise)
    // Matches: github.com, git.corp.adobe.com, github.mycompany.com, etc.
    const prPattern = /^https:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull\/(\d+)/;
    const match = tab.url.match(prPattern);
    
    // Verify it looks like a GitHub instance (has /pull/ in URL structure)
    const isGitHubLike = match && tab.url.includes('/pull/');
    
    if (!match || !isGitHubLike) {
      showNotPrMessage();
      return;
    }
    
    currentState.isPrPage = true;
    currentState.gitHost = match[1]; // e.g., "github.com" or "git.corp.adobe.com"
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
    // Try to ping existing content script
    const response = await chrome.tabs.sendMessage(tabId, { action: 'ping' }).catch(() => null);
    
    if (response?.pong) {
      return; // Content script already loaded
    }
    
    // Inject content script
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content_script.js']
    });
    
    // Wait for script to initialize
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
  
  // Validate settings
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
    
    // Send message to background script to start review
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
  
  // Hide progress, show report
  elements.progressSection.classList.remove('active');
  elements.reportSection.classList.add('active');
  
  // Update summary stats
  const severityCounts = report.severityCounts || {};
  elements.criticalCount.textContent = severityCounts.critical || 0;
  elements.highCount.textContent = severityCounts.high || 0;
  elements.mediumCount.textContent = severityCounts.medium || 0;
  elements.lowCount.textContent = severityCounts.low || 0;
  
  // Update risk score
  const riskLevel = report.riskLevel || 'low';
  const riskLabels = {
    low: '✅ Low Risk',
    medium: '⚡ Medium Risk',
    high: '⚠️ High Risk',
    critical: '🚨 Critical Risk'
  };
  elements.riskScore.textContent = riskLabels[riskLevel];
  elements.riskScore.className = `risk-score ${riskLevel}`;
  
  // Update executive summary
  elements.executiveSummary.textContent = report.executiveSummary || 'No summary available.';
  
  // Populate recommendations
  populateRecommendations(report.recommendations || []);
  
  // Populate issues
  populateIssues(report.issues || []);
  
  // Populate files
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
 * Populate issues list
 */
function populateIssues(issues) {
  elements.issuesList.innerHTML = '';
  elements.issuesCount.textContent = issues.length;
  
  if (issues.length === 0) {
    elements.issuesList.innerHTML = '<p style="padding: 16px; color: var(--text-muted); font-size: 12px;">No issues found. Great job! 🎉</p>';
    return;
  }
  
  issues.forEach(issue => {
    const item = document.createElement('div');
    item.className = 'issue-item';
    item.innerHTML = `
      <div class="issue-header">
        <span class="severity-indicator ${issue.severity || 'info'}"></span>
        <span class="issue-title">${escapeHtml(issue.title)}</span>
      </div>
      <div class="issue-meta">
        <span class="issue-file">${escapeHtml(issue.file || 'Unknown')}</span>
        <span class="issue-type">${escapeHtml(issue.type || 'General')}</span>
      </div>
    `;
    item.addEventListener('click', () => showIssueDetails(issue));
    elements.issuesList.appendChild(item);
  });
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
 * Show issue details (could be expanded to modal)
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
      sections.push(`- **File:** \`${issue.file}\``);
      sections.push(`- **Type:** ${issue.type}`);
      if (issue.description) {
        sections.push(`\n${issue.description}`);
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
  // Start review button
  elements.startReviewBtn.addEventListener('click', startReview);
  
  // Settings button
  elements.settingsBtn.addEventListener('click', showSettingsPanel);
  
  // Popout button - opens in persistent window
  if (elements.popoutBtn) {
    elements.popoutBtn.addEventListener('click', openInWindow);
  }
  
  // Save settings button
  elements.saveSettingsBtn.addEventListener('click', saveSettings);
  
  // Back button
  elements.backBtn.addEventListener('click', showReviewPanel);
  
  // Export buttons
  elements.exportMdBtn.addEventListener('click', exportMarkdown);
  elements.exportJsonBtn.addEventListener('click', exportJson);
  
  // Tabs
  elements.tabs.forEach(tab => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });
}

/**
 * Open the popup content in a persistent window
 */
function openInWindow() {
  // Get current tab URL to pass to the window
  const tabUrl = currentState.currentTab?.url || '';
  const tabId = currentState.currentTab?.id || '';
  
  // Create URL with parameters
  const windowUrl = chrome.runtime.getURL('panel.html') + 
    `?tabUrl=${encodeURIComponent(tabUrl)}&tabId=${tabId}`;
  
  // Open as a new window
  chrome.windows.create({
    url: windowUrl,
    type: 'popup',
    width: 520,
    height: 700,
    focused: true
  });
  
  // Close the popup
  window.close();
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
  // Update tab buttons
  elements.tabs.forEach(tab => {
    tab.classList.toggle('active', tab.dataset.tab === tabName);
  });
  
  // Update tab content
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
  // Simple notification - could be enhanced with a toast
  console.log('Notification:', message);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Initialize popup when DOM is ready
document.addEventListener('DOMContentLoaded', init);
