/**
 * PR Code Review AI - Options Page Script
 * Handles settings configuration and persistence
 */

// DOM Elements
const elements = {
  apiEndpoint: document.getElementById('apiEndpoint'),
  apiKey: document.getElementById('apiKey'),
  modelName: document.getElementById('modelName'),
  maxTokens: document.getElementById('maxTokens'),
  saveBtn: document.getElementById('saveBtn'),
  testBtn: document.getElementById('testBtn'),
  alertBox: document.getElementById('alertBox'),
  statusIndicator: document.getElementById('statusIndicator'),
  statusText: document.getElementById('statusText'),
  presetBtns: document.querySelectorAll('.preset-btn')
};

// Provider presets
const PRESETS = {
  openai: {
    endpoint: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o'
  },
  azure: {
    endpoint: 'https://{resource}.cognitiveservices.azure.com/openai/deployments/{deployment}/chat/completions?api-version=2024-12-01-preview',
    model: ''
  },
  groq: {
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    model: 'llama-3.3-70b-versatile'
  },
  local: {
    endpoint: 'http://localhost:11434/v1/chat/completions',
    model: 'llama3'
  }
};

/**
 * Initialize the options page
 */
async function init() {
  await loadSettings();
  setupEventListeners();
  updateStatusIndicator();
}

/**
 * Load saved settings
 */
async function loadSettings() {
  try {
    const settings = await chrome.storage.local.get([
      'apiEndpoint',
      'apiKey',
      'modelName',
      'maxTokens'
    ]);

    elements.apiEndpoint.value = settings.apiEndpoint || '';
    elements.apiKey.value = settings.apiKey || '';
    elements.modelName.value = settings.modelName || 'gpt-4o';
    elements.maxTokens.value = settings.maxTokens || 4096;
  } catch (error) {
    console.error('Failed to load settings:', error);
    showAlert('Failed to load settings', 'error');
  }
}

/**
 * Save settings to storage
 */
async function saveSettings() {
  try {
    const settings = {
      apiEndpoint: elements.apiEndpoint.value.trim(),
      apiKey: elements.apiKey.value.trim(),
      modelName: elements.modelName.value.trim(),
      maxTokens: parseInt(elements.maxTokens.value, 10) || 4096
    };

    // Validate required fields
    if (!settings.apiEndpoint) {
      showAlert('Please enter an API endpoint', 'error');
      return;
    }

    if (!settings.apiKey) {
      showAlert('Please enter an API key', 'error');
      return;
    }

    await chrome.storage.local.set(settings);
    showAlert('Settings saved successfully! ✓', 'success');
    updateStatusIndicator();
  } catch (error) {
    console.error('Failed to save settings:', error);
    showAlert('Failed to save settings: ' + error.message, 'error');
  }
}

/**
 * Test the API connection
 */
async function testConnection() {
  const endpoint = elements.apiEndpoint.value.trim();
  const apiKey = elements.apiKey.value.trim();
  const model = elements.modelName.value.trim();

  if (!endpoint || !apiKey) {
    showAlert('Please enter both endpoint and API key first', 'error');
    return;
  }

  elements.testBtn.disabled = true;
  elements.testBtn.textContent = '⏳ Testing...';

  try {
    // Detect if Azure
    const isAzure = endpoint.includes('cognitiveservices.azure.com') || 
                    endpoint.includes('openai.azure.com');

    const headers = {
      'Content-Type': 'application/json'
    };

    if (isAzure) {
      headers['api-key'] = apiKey;
    } else {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const body = {
      messages: [
        { role: 'user', content: 'Say "Connection successful!" in exactly those words.' }
      ],
      max_tokens: 20,
      temperature: 0
    };

    if (!isAzure && model) {
      body.model = model;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error?.message || `HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || 
                   data.content?.[0]?.text || 
                   'Response received';

    showAlert(`✅ Connection successful! Response: "${content}"`, 'success');
  } catch (error) {
    console.error('Connection test failed:', error);
    showAlert(`❌ Connection failed: ${error.message}`, 'error');
  } finally {
    elements.testBtn.disabled = false;
    elements.testBtn.textContent = '🧪 Test Connection';
  }
}

/**
 * Apply a provider preset
 */
function applyPreset(presetName) {
  const preset = PRESETS[presetName];
  if (!preset) return;

  elements.apiEndpoint.value = preset.endpoint;
  elements.modelName.value = preset.model;

  // Highlight the selected preset
  elements.presetBtns.forEach(btn => {
    btn.style.background = btn.dataset.preset === presetName 
      ? 'var(--accent-blue)' 
      : 'var(--bg-tertiary)';
    btn.style.color = btn.dataset.preset === presetName 
      ? 'white' 
      : 'var(--text-secondary)';
  });

  showAlert(`Applied ${presetName.charAt(0).toUpperCase() + presetName.slice(1)} preset. Don't forget to add your API key!`, 'success');
}

/**
 * Update the status indicator
 */
async function updateStatusIndicator() {
  try {
    const settings = await chrome.storage.local.get(['apiEndpoint', 'apiKey']);
    const isConfigured = settings.apiEndpoint && settings.apiKey;

    elements.statusIndicator.className = `status-indicator ${isConfigured ? 'configured' : 'not-configured'}`;
    elements.statusText.textContent = isConfigured ? 'Configured' : 'Not Configured';
  } catch (error) {
    console.error('Failed to check status:', error);
  }
}

/**
 * Show an alert message
 */
function showAlert(message, type) {
  elements.alertBox.textContent = message;
  elements.alertBox.className = `alert ${type}`;

  // Auto-hide success messages
  if (type === 'success') {
    setTimeout(() => {
      elements.alertBox.className = 'alert';
    }, 5000);
  }
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
  elements.saveBtn.addEventListener('click', saveSettings);
  elements.testBtn.addEventListener('click', testConnection);

  elements.presetBtns.forEach(btn => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
  });

  // Save on Enter key in inputs
  [elements.apiEndpoint, elements.apiKey, elements.modelName, elements.maxTokens].forEach(input => {
    input.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        saveSettings();
      }
    });
  });
}

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);
