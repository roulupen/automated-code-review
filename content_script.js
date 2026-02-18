/**
 * PR Code Review AI - Content Script
 * Extracts code diff data from GitHub Pull Request pages
 * 
 * Designed to be resilient to GitHub UI changes by using multiple selector strategies
 */

(function() {
  'use strict';

  // Prevent multiple injections
  if (window.__prCodeReviewInjected) {
    return;
  }
  window.__prCodeReviewInjected = true;

  /**
   * Selector configurations for GitHub elements
   * Multiple fallback selectors for resilience against UI changes
   */
  const SELECTORS = {
    // PR Title
    prTitle: [
      '.gh-header-title .js-issue-title',
      '.gh-header-title span.markdown-title',
      '[data-hovercard-type="pull_request"] .markdown-title',
      '.js-issue-title',
      'h1.gh-header-title'
    ],
    
    // PR Author
    prAuthor: [
      '.pull-header-meta .author',
      '.gh-header-meta .author',
      '[data-hovercard-type="user"]',
      '.opened-by a.Link--muted'
    ],
    
    // PR Description
    prDescription: [
      '.comment-body.markdown-body',
      '.js-comment-body',
      '.timeline-comment-wrapper .comment-body',
      'td.comment-body'
    ],
    
    // Files Changed Tab
    filesTab: [
      '#files_tab_counter',
      '[data-tab-item="files-tab"]',
      'a#files-tab',
      'a[href$="/files"]',
      '.tabnav-tab:contains("Files changed")'
    ],
    
    // File entries in Files Changed view
    // Order matters: more specific selectors first
    fileEntries: [
      '.file.js-file',                              // GitHub.com main selector
      'div[data-details-container-group="file"]',   // GitHub.com alternative
      '.js-diff-progressive-container > .file',     // Direct children only
      '.diff-view > .file',                         // Direct children only
      '[data-file-type="file"]',                    // Only file type, not other types
      '.file[data-file-type]'                       // File with data attribute
    ],
    
    // File header/name
    fileName: [
      '.file-header[data-path]',
      '.file-info a.Link--primary',
      '.Truncate a[title]',
      'a.Link--primary[title]',
      '.file-header .file-info a',
      '[data-path]'
    ],
    
    // Diff content containers
    diffContainer: [
      '.js-file-content',
      '.blob-wrapper',
      '.data.highlight',
      'table.diff-table',
      '.diff-table'
    ],
    
    // Added lines
    addedLines: [
      '.blob-code.blob-code-addition',
      '.diff-table .blob-code-addition',
      'td.blob-code-addition',
      '.line-addition'
    ],
    
    // Removed lines
    removedLines: [
      '.blob-code.blob-code-deletion',
      '.diff-table .blob-code-deletion', 
      'td.blob-code-deletion',
      '.line-deletion'
    ],
    
    // Context lines
    contextLines: [
      '.blob-code.blob-code-context',
      '.diff-table .blob-code-context',
      'td.blob-code-context'
    ],
    
    // Expand buttons for collapsed diffs (VERY specific to avoid clicking comment buttons)
    expandButtons: [
      '.blob-expand.js-expand',           // GitHub's diff expand button specifically
      'button.js-expand-full.blob-expand', // Full file expand button
      '.diff-expander.btn-link'            // Diff expander with btn-link class
      // REMOVED generic selectors that were clicking comment buttons:
      // '.js-expand' - too generic, matches comment buttons
      // '[data-action="expand"]' - too generic
    ],
    
    // Load more button for large diffs (specific selectors only)
    loadMoreButtons: [
      '.js-diff-load-container .load-diff-button',  // Load diff in container
      'button.load-diff-button'                      // Load diff button specifically
      // REMOVED: '[data-action="load-diff"]' - too generic
    ],
    
    // Stats (additions/deletions)
    prStats: [
      '.diffstat',
      '#diffstat',
      '.toc-diff-stats',
      '.pr-review-tools .diffstat'
    ],
    
    // File status badges (added/modified/deleted/renamed)
    fileStatus: [
      '.file-header .diffstat',
      '.file-info .diffstat',
      '.file-mode',
      '[data-file-type]'
    ]
  };

  /**
   * Find element using multiple selector strategies
   */
  function findElement(selectorKey, parent = document) {
    const selectors = SELECTORS[selectorKey] || [];
    
    for (const selector of selectors) {
      try {
        // Handle :contains pseudo-selector (not native)
        if (selector.includes(':contains')) {
          const match = selector.match(/(.+):contains\("(.+)"\)/);
          if (match) {
            const elements = parent.querySelectorAll(match[1]);
            for (const el of elements) {
              if (el.textContent.includes(match[2])) {
                return el;
              }
            }
          }
          continue;
        }
        
        const element = parent.querySelector(selector);
        if (element) {
          return element;
        }
      } catch (e) {
        // Invalid selector, try next
        continue;
      }
    }
    return null;
  }

  /**
   * Find all elements using multiple selector strategies
   */
  function findAllElements(selectorKey, parent = document) {
    const selectors = SELECTORS[selectorKey] || [];
    const results = new Set();
    
    for (const selector of selectors) {
      try {
        if (selector.includes(':contains')) {
          continue; // Skip custom selectors for querySelectorAll
        }
        
        const elements = parent.querySelectorAll(selector);
        elements.forEach(el => results.add(el));
      } catch (e) {
        continue;
      }
    }
    
    return Array.from(results);
  }

  /**
   * Wait for an element to appear in the DOM
   */
  function waitForElement(selectorKey, timeout = 10000) {
    return new Promise((resolve, reject) => {
      const startTime = Date.now();
      
      function check() {
        const element = findElement(selectorKey);
        if (element) {
          resolve(element);
          return;
        }
        
        if (Date.now() - startTime > timeout) {
          reject(new Error(`Timeout waiting for element: ${selectorKey}`));
          return;
        }
        
        requestAnimationFrame(check);
      }
      
      check();
    });
  }

  /**
   * Get basic PR information from the page
   */
  function getPrInfo() {
    try {
      // Extract PR title
      const titleEl = findElement('prTitle');
      const title = titleEl?.textContent?.trim() || 'Unknown PR';
      
      // Extract author
      const authorEl = findElement('prAuthor');
      const author = authorEl?.textContent?.trim() || 'Unknown';
      
      // Extract description
      const descEl = findElement('prDescription');
      const description = descEl?.textContent?.trim() || '';
      
      // Extract stats from URL and page (works with GitHub.com and GitHub Enterprise)
      const urlMatch = window.location.pathname.match(/\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
      const host = window.location.hostname; // e.g., "github.com" or "git.corp.adobe.com"
      const repo = urlMatch ? `${urlMatch[1]}/${urlMatch[2]}` : 'Unknown';
      const prNumber = urlMatch ? urlMatch[3] : '0';
      
      // Get file count
      const filesTabCounter = findElement('filesTab');
      const fileCountText = filesTabCounter?.textContent?.trim() || '0';
      const fileCount = parseInt(fileCountText.replace(/[^0-9]/g, ''), 10) || 0;
      
      // Get additions/deletions from diffstat
      const statsEl = findElement('prStats');
      let additions = 0;
      let deletions = 0;
      
      if (statsEl) {
        const statsText = statsEl.textContent || '';
        const addMatch = statsText.match(/\+(\d+)/);
        const delMatch = statsText.match(/-(\d+)/);
        additions = addMatch ? parseInt(addMatch[1], 10) : 0;
        deletions = delMatch ? parseInt(delMatch[1], 10) : 0;
      }
      
      return {
        title,
        author,
        description,
        host,
        repo,
        prNumber,
        fileCount,
        additions,
        deletions,
        url: window.location.href
      };
    } catch (error) {
      console.error('Error getting PR info:', error);
      return {
        title: 'Unknown PR',
        author: 'Unknown',
        description: '',
        host: window.location.hostname,
        repo: 'Unknown',
        prNumber: '0',
        fileCount: 0,
        additions: 0,
        deletions: 0,
        url: window.location.href,
        error: error.message
      };
    }
  }

  /**
   * Navigate to the Files Changed tab
   */
  async function navigateToFilesTab() {
    // Check if already on files tab
    if (window.location.href.includes('/files')) {
      return true;
    }
    
    // Try to find and click files tab
    const filesTab = findElement('filesTab');
    if (filesTab) {
      const link = filesTab.closest('a') || filesTab.querySelector('a') || filesTab;
      if (link && link.href) {
        window.location.href = link.href;
        await new Promise(resolve => setTimeout(resolve, 2000));
        return true;
      }
    }
    
    // Fallback: modify URL directly
    const currentUrl = window.location.href;
    const filesUrl = currentUrl.replace(/\/pull\/(\d+).*/, '/pull/$1/files');
    if (filesUrl !== currentUrl) {
      window.location.href = filesUrl;
      await new Promise(resolve => setTimeout(resolve, 2000));
      return true;
    }
    
    return false;
  }

  /**
   * Expand all collapsed diffs
   * SAFETY: Only clicks buttons that are clearly diff expanders, not comment buttons
   */
  async function expandAllDiffs() {
    let expanded = 0;
    
    // Safety check: words that indicate a button we should NOT click
    const dangerousWords = ['comment', 'review', 'reply', 'suggest', 'submit', 'cancel', 'close', 'approve', 'request'];
    
    function isSafeToClick(button) {
      const text = (button.textContent || '').toLowerCase();
      const ariaLabel = (button.getAttribute('aria-label') || '').toLowerCase();
      const title = (button.getAttribute('title') || '').toLowerCase();
      const allText = text + ' ' + ariaLabel + ' ' + title;
      
      // Don't click if it contains dangerous words
      for (const word of dangerousWords) {
        if (allText.includes(word)) {
          console.log(`[PR Code Review AI] Skipping button with text: "${allText.substring(0, 50)}"`);
          return false;
        }
      }
      
      // Don't click if it looks like a form submit button
      if (button.type === 'submit') {
        console.log('[PR Code Review AI] Skipping submit button');
        return false;
      }
      
      // Don't click if it's inside a comment form
      if (button.closest('.js-comment-form, .review-comment, .comment-form, .inline-comment-form')) {
        console.log('[PR Code Review AI] Skipping button inside comment form');
        return false;
      }
      
      return true;
    }
    
    // Click expand buttons (with safety checks)
    const expandButtons = findAllElements('expandButtons');
    console.log(`[PR Code Review AI] Found ${expandButtons.length} potential expand buttons`);
    
    for (const button of expandButtons) {
      try {
        if (isSafeToClick(button)) {
          button.click();
          expanded++;
          await sleep(100);
        }
      } catch (e) {
        // Button might not be clickable
      }
    }
    
    // Click load more buttons (with safety checks)
    const loadMoreButtons = findAllElements('loadMoreButtons');
    console.log(`[PR Code Review AI] Found ${loadMoreButtons.length} potential load more buttons`);
    
    for (const button of loadMoreButtons) {
      try {
        if (isSafeToClick(button)) {
          button.click();
          expanded++;
          await sleep(500);
        }
      } catch (e) {
        // Continue
      }
    }
    
    console.log(`[PR Code Review AI] Expanded ${expanded} sections`);
    return expanded;
  }

  /**
   * Sleep utility
   */
  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Detect file language from extension
   */
  function detectLanguage(filename) {
    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const languageMap = {
      'js': 'JavaScript',
      'jsx': 'JavaScript (JSX)',
      'ts': 'TypeScript',
      'tsx': 'TypeScript (TSX)',
      'py': 'Python',
      'rb': 'Ruby',
      'java': 'Java',
      'kt': 'Kotlin',
      'go': 'Go',
      'rs': 'Rust',
      'c': 'C',
      'cpp': 'C++',
      'cc': 'C++',
      'h': 'C/C++ Header',
      'hpp': 'C++ Header',
      'cs': 'C#',
      'php': 'PHP',
      'swift': 'Swift',
      'scala': 'Scala',
      'sh': 'Shell',
      'bash': 'Bash',
      'zsh': 'Zsh',
      'ps1': 'PowerShell',
      'sql': 'SQL',
      'html': 'HTML',
      'htm': 'HTML',
      'css': 'CSS',
      'scss': 'SCSS',
      'sass': 'Sass',
      'less': 'Less',
      'json': 'JSON',
      'yaml': 'YAML',
      'yml': 'YAML',
      'xml': 'XML',
      'md': 'Markdown',
      'txt': 'Text',
      'dockerfile': 'Dockerfile',
      'makefile': 'Makefile',
      'vue': 'Vue',
      'svelte': 'Svelte'
    };
    
    return languageMap[ext] || ext.toUpperCase() || 'Unknown';
  }

  /**
   * Detect file status from the file header
   */
  function detectFileStatus(fileElement) {
    // Check for data attributes first
    const fileType = fileElement.getAttribute('data-file-type');
    if (fileType) {
      const typeMap = {
        'added': 'added',
        'deleted': 'removed',
        'modified': 'modified',
        'renamed': 'renamed'
      };
      return typeMap[fileType.toLowerCase()] || 'modified';
    }
    
    // Check for status text in file header
    const headerText = fileElement.querySelector('.file-header')?.textContent?.toLowerCase() || '';
    if (headerText.includes('new file') || headerText.includes('added')) return 'added';
    if (headerText.includes('deleted') || headerText.includes('removed')) return 'removed';
    if (headerText.includes('renamed')) return 'renamed';
    
    return 'modified';
  }

  /**
   * Check if file is binary
   */
  function isBinaryFile(fileElement) {
    const content = fileElement.textContent?.toLowerCase() || '';
    return content.includes('binary file') || 
           content.includes('cannot display') ||
           content.includes('git-lfs') ||
           content.includes('stored with git lfs');
  }

  /**
   * Extract diff content from a file element
   */
  function extractDiffContent(fileElement) {
    const diff = {
      additions: [],
      deletions: [],
      context: [],
      fullDiff: []
    };
    
    // Find diff table or container
    const diffContainer = findElement('diffContainer', fileElement);
    if (!diffContainer) {
      return diff;
    }
    
    // Try to get structured diff lines
    const addedLines = findAllElements('addedLines', fileElement);
    const removedLines = findAllElements('removedLines', fileElement);
    const contextLines = findAllElements('contextLines', fileElement);
    
    // Process added lines
    addedLines.forEach(line => {
      const content = extractLineContent(line);
      if (content !== null) {
        diff.additions.push(content);
        diff.fullDiff.push({ type: 'add', content });
      }
    });
    
    // Process removed lines
    removedLines.forEach(line => {
      const content = extractLineContent(line);
      if (content !== null) {
        diff.deletions.push(content);
        diff.fullDiff.push({ type: 'del', content });
      }
    });
    
    // Process context lines
    contextLines.forEach(line => {
      const content = extractLineContent(line);
      if (content !== null) {
        diff.context.push(content);
        diff.fullDiff.push({ type: 'ctx', content });
      }
    });
    
    // If no structured data, try to extract raw diff text
    if (diff.fullDiff.length === 0) {
      const rows = diffContainer.querySelectorAll('tr');
      rows.forEach(row => {
        const cells = row.querySelectorAll('td');
        const lastCell = cells[cells.length - 1];
        if (lastCell) {
          const content = lastCell.textContent || '';
          const className = row.className || '';
          
          if (className.includes('addition') || row.querySelector('.blob-code-addition')) {
            diff.additions.push(content);
            diff.fullDiff.push({ type: 'add', content });
          } else if (className.includes('deletion') || row.querySelector('.blob-code-deletion')) {
            diff.deletions.push(content);
            diff.fullDiff.push({ type: 'del', content });
          } else {
            diff.context.push(content);
            diff.fullDiff.push({ type: 'ctx', content });
          }
        }
      });
    }
    
    return diff;
  }

  /**
   * Extract text content from a diff line element
   */
  function extractLineContent(lineElement) {
    // Try to get code content specifically
    const codeEl = lineElement.querySelector('.blob-code-inner') || 
                   lineElement.querySelector('span') ||
                   lineElement;
    
    // Get text content, preserving whitespace
    let content = '';
    
    if (codeEl) {
      // Walk through child nodes to preserve structure
      const walker = document.createTreeWalker(
        codeEl,
        NodeFilter.SHOW_TEXT,
        null,
        false
      );
      
      let node;
      while (node = walker.nextNode()) {
        content += node.textContent;
      }
    }
    
    return content || lineElement.textContent || '';
  }

  /**
   * Extract all files from the PR
   */
  async function extractAllFiles(progressCallback, options = {}) {
    const files = [];
    const seenFilePaths = new Set(); // Track unique file paths to prevent duplicates
    
    // Make sure we're on the files tab
    await navigateToFilesTab();
    
    // Wait for content to load
    await sleep(1000);
    
    // Expand collapsed diffs (can be disabled for safety)
    // DISABLED by default due to issues with GitHub Enterprise clicking wrong buttons
    const shouldExpand = options.expandDiffs !== false && false; // Currently disabled
    if (shouldExpand) {
      console.log('[PR Code Review AI] Auto-expanding diffs...');
      await expandAllDiffs();
      await sleep(500);
    } else {
      console.log('[PR Code Review AI] Auto-expand disabled for safety. Extracting visible diffs only.');
    }
    
    // Find all file entries
    const fileElements = findAllElements('fileEntries');
    
    // Filter to get only unique file containers (dedupe by checking if already processed)
    const uniqueFileElements = [];
    for (const el of fileElements) {
      // Check if this element is a child of an already-added element (nested match)
      const isNested = uniqueFileElements.some(parent => parent.contains(el) && parent !== el);
      // Check if this element contains an already-added element (parent of existing)
      const isParent = uniqueFileElements.some(child => el.contains(child) && el !== child);
      
      if (!isNested && !isParent) {
        uniqueFileElements.push(el);
      } else if (isParent) {
        // Replace the child with the parent (prefer larger container)
        const childIndex = uniqueFileElements.findIndex(child => el.contains(child) && el !== child);
        if (childIndex >= 0) {
          uniqueFileElements[childIndex] = el;
        }
      }
    }
    
    const totalFiles = uniqueFileElements.length;
    console.log(`[PR Code Review AI] Found ${totalFiles} unique file elements (from ${fileElements.length} matched elements)`);
    
    if (progressCallback) {
      progressCallback(0, totalFiles, 'Found files, starting extraction...');
    }
    
    for (let i = 0; i < uniqueFileElements.length; i++) {
      const fileEl = uniqueFileElements[i];
      
      try {
        // Get file name
        const fileNameEl = findElement('fileName', fileEl);
        const fileName = fileNameEl?.getAttribute('data-path') || 
                        fileNameEl?.getAttribute('title') ||
                        fileNameEl?.textContent?.trim() ||
                        `Unknown file ${i + 1}`;
        
        // Skip if we've already processed this file path (additional deduplication)
        if (seenFilePaths.has(fileName)) {
          console.log(`[PR Code Review AI] Skipping duplicate file: ${fileName}`);
          continue;
        }
        seenFilePaths.add(fileName);
        
        // Check if binary
        if (isBinaryFile(fileEl)) {
          files.push({
            name: fileName,
            language: detectLanguage(fileName),
            status: detectFileStatus(fileEl),
            isBinary: true,
            diff: null,
            error: 'Binary file - skipped'
          });
          
          if (progressCallback) {
            progressCallback(files.length, totalFiles, `Skipped binary: ${fileName}`);
          }
          continue;
        }
        
        // Extract diff content
        const diff = extractDiffContent(fileEl);
        
        files.push({
          name: fileName,
          language: detectLanguage(fileName),
          status: detectFileStatus(fileEl),
          isBinary: false,
          diff: {
            additions: diff.additions,
            deletions: diff.deletions,
            context: diff.context,
            addedCount: diff.additions.length,
            deletedCount: diff.deletions.length,
            fullDiff: diff.fullDiff
          }
        });
        
        if (progressCallback) {
          progressCallback(files.length, totalFiles, `Extracted: ${fileName}`);
        }
        
      } catch (error) {
        console.error(`Error extracting file ${i}:`, error);
        files.push({
          name: `Error file ${i + 1}`,
          error: error.message
        });
      }
      
      // Small delay to prevent UI freezing
      if (i % 5 === 0) {
        await sleep(50);
      }
    }
    
    console.log(`[PR Code Review AI] Extracted ${files.length} unique files`);
    return files;
  }

  /**
   * Format extracted files for LLM processing
   */
  function formatFilesForLLM(files) {
    return files.map(file => {
      if (file.isBinary || file.error) {
        return {
          path: file.name,
          language: file.language,
          status: file.status,
          skipped: true,
          reason: file.error || 'Binary file'
        };
      }
      
      // Build unified diff format
      let unifiedDiff = '';
      if (file.diff?.fullDiff) {
        file.diff.fullDiff.forEach(line => {
          const prefix = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
          unifiedDiff += `${prefix}${line.content}\n`;
        });
      }
      
      return {
        path: file.name,
        language: file.language,
        status: file.status,
        additions: file.diff?.addedCount || 0,
        deletions: file.diff?.deletedCount || 0,
        diff: unifiedDiff || 'No diff content extracted',
        addedLines: file.diff?.additions || [],
        deletedLines: file.diff?.deletions || []
      };
    });
  }

  /**
   * Message handler for communication with popup/background
   */
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // Handle ping
    if (message.action === 'ping') {
      sendResponse({ pong: true });
      return true;
    }
    
    // Handle getPrInfo
    if (message.action === 'getPrInfo') {
      const prInfo = getPrInfo();
      sendResponse({ success: true, data: prInfo });
      return true;
    }
    
    // Handle extractFiles
    if (message.action === 'extractFiles') {
      // Use async function with sendResponse
      (async () => {
        try {
          const progressCallback = (current, total, status) => {
            // Send progress updates to background
            chrome.runtime.sendMessage({
              action: 'extractionProgress',
              current,
              total,
              status
            });
          };
          
          const files = await extractAllFiles(progressCallback);
          const formattedFiles = formatFilesForLLM(files);
          
          sendResponse({
            success: true,
            data: {
              files: formattedFiles,
              totalFiles: files.length,
              extractedFiles: files.filter(f => !f.error && !f.isBinary).length
            }
          });
        } catch (error) {
          console.error('File extraction error:', error);
          sendResponse({
            success: false,
            error: error.message
          });
        }
      })();
      
      return true; // Keep channel open for async response
    }
    
    // Handle expandDiffs
    if (message.action === 'expandDiffs') {
      (async () => {
        const expanded = await expandAllDiffs();
        sendResponse({ success: true, expanded });
      })();
      return true;
    }
    
    // Handle navigateToLine - scroll to specific file and line in PR
    if (message.action === 'navigateToLine') {
      (async () => {
        try {
          const result = await navigateToFileAndLine(message.filePath, message.lineNumber);
          sendResponse({ success: result.success, message: result.message });
        } catch (error) {
          sendResponse({ success: false, error: error.message });
        }
      })();
      return true;
    }
    
    return false;
  });

  /**
   * Navigate to a specific file and line number in the PR diff view
   */
  async function navigateToFileAndLine(filePath, lineNumber) {
    console.log(`[PR Code Review AI] Navigating to ${filePath}${lineNumber ? `:${lineNumber}` : ''}`);
    
    // Make sure we're on the files tab
    if (!window.location.href.includes('/files')) {
      const filesUrl = window.location.href.replace(/\/pull\/(\d+).*/, '/pull/$1/files');
      window.location.href = filesUrl;
      await sleep(1500);
    }
    
    // Find the file element
    const fileElements = findAllElements('fileEntries');
    let targetFileElement = null;
    
    for (const fileEl of fileElements) {
      const fileNameEl = findElement('fileName', fileEl);
      const fileName = fileNameEl?.getAttribute('data-path') || 
                      fileNameEl?.getAttribute('title') ||
                      fileNameEl?.textContent?.trim() || '';
      
      // Match file path (could be exact match or partial match)
      if (fileName === filePath || 
          fileName.endsWith(filePath) || 
          filePath.endsWith(fileName) ||
          fileName.includes(filePath) ||
          filePath.includes(fileName)) {
        targetFileElement = fileEl;
        console.log(`[PR Code Review AI] Found matching file: ${fileName}`);
        break;
      }
    }
    
    if (!targetFileElement) {
      console.warn(`[PR Code Review AI] Could not find file: ${filePath}`);
      // Try to scroll to an element with the file path in its text
      const allElements = document.querySelectorAll('[data-path], .file-header, .file-info a');
      for (const el of allElements) {
        const text = el.getAttribute('data-path') || el.textContent || '';
        if (text.includes(filePath) || filePath.includes(text)) {
          targetFileElement = el.closest('.file') || el;
          break;
        }
      }
    }
    
    if (targetFileElement) {
      // Scroll the file into view
      targetFileElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
      
      // Highlight the file briefly
      const originalBg = targetFileElement.style.backgroundColor;
      targetFileElement.style.backgroundColor = 'rgba(88, 166, 255, 0.2)';
      targetFileElement.style.transition = 'background-color 0.3s';
      
      setTimeout(() => {
        targetFileElement.style.backgroundColor = originalBg;
      }, 2000);
      
      // If we have a line number, try to find and highlight that specific line
      if (lineNumber) {
        await sleep(500); // Wait for scroll to complete
        const found = highlightLineNumber(targetFileElement, lineNumber);
        if (found) {
          return { success: true, message: `Navigated to ${filePath} line ${lineNumber}` };
        }
      }
      
      return { success: true, message: `Navigated to ${filePath}` };
    }
    
    return { success: false, message: `Could not find file: ${filePath}` };
  }

  /**
   * Highlight a specific line number in the diff
   */
  function highlightLineNumber(fileElement, lineNumber) {
    // Parse line number (could be "45" or "45-52")
    const lineNum = parseInt(lineNumber.toString().split('-')[0], 10);
    if (isNaN(lineNum)) return false;
    
    // Try various selectors to find the line
    const lineSelectors = [
      `[data-line-number="${lineNum}"]`,
      `#diff-${lineNum}`,
      `.blob-num[data-line-number="${lineNum}"]`,
      `td[data-line-number="${lineNum}"]`,
      `.line-number-${lineNum}`
    ];
    
    // Also try to find by looking at line number cells
    const lineNumberCells = fileElement.querySelectorAll('.blob-num, .line-number, [data-line-number]');
    
    for (const cell of lineNumberCells) {
      const cellLineNum = cell.getAttribute('data-line-number') || 
                         cell.textContent?.trim();
      
      if (parseInt(cellLineNum, 10) === lineNum) {
        // Found the line! Scroll to it and highlight
        const row = cell.closest('tr') || cell.parentElement;
        if (row) {
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
          
          // Highlight the row
          const originalBg = row.style.backgroundColor;
          row.style.backgroundColor = 'rgba(255, 200, 0, 0.3)';
          row.style.transition = 'background-color 0.3s';
          
          // Add a pulsing effect
          row.style.animation = 'pulse-highlight 1s ease-in-out 3';
          
          setTimeout(() => {
            row.style.backgroundColor = originalBg;
            row.style.animation = '';
          }, 3000);
          
          console.log(`[PR Code Review AI] Highlighted line ${lineNum}`);
          return true;
        }
      }
    }
    
    // Fallback: try the selectors
    for (const selector of lineSelectors) {
      try {
        const element = fileElement.querySelector(selector);
        if (element) {
          const row = element.closest('tr') || element.parentElement;
          row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return true;
        }
      } catch (e) {
        continue;
      }
    }
    
    console.warn(`[PR Code Review AI] Could not find line ${lineNum} in file`);
    return false;
  }

  // Add CSS for highlight animation
  const style = document.createElement('style');
  style.textContent = `
    @keyframes pulse-highlight {
      0%, 100% { background-color: rgba(255, 200, 0, 0.3); }
      50% { background-color: rgba(255, 200, 0, 0.6); }
    }
  `;
  document.head.appendChild(style);

  // Log successful injection
  console.log('[PR Code Review AI] Content script loaded successfully');
})();
