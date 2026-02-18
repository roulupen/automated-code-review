# PR Code Review AI

A Chrome Extension that performs automated AI-powered code review for GitHub Pull Requests.

![Manifest V3](https://img.shields.io/badge/Manifest-V3-green)
![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-blue)
![License](https://img.shields.io/badge/License-MIT-yellow)

## Features

- 🔍 **Automatic PR Detection** - Detects when you're viewing a GitHub Pull Request
- 📄 **Full Code Extraction** - Extracts complete diffs from all files in the PR
- 🤖 **AI-Powered Review** - Sends code to configurable LLM for comprehensive analysis
- 📊 **Structured Reports** - Generates holistic review with severity-classified issues
- 📥 **Export Options** - Export reports as Markdown or JSON
- 🔒 **Secure** - API keys stored locally, no external data storage

## How It Works

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   GitHub PR     │────▶│  Content Script  │────▶│ Background.js   │
│   (DOM)         │     │  (Extraction)    │     │ (Orchestration) │
└─────────────────┘     └──────────────────┘     └────────┬────────┘
                                                          │
                                                          ▼
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   Popup UI      │◀────│  Review Report   │◀────│   LLM API       │
│   (Display)     │     │  (Aggregation)   │     │   (Analysis)    │
└─────────────────┘     └──────────────────┘     └─────────────────┘
```

1. **Detection**: When you open a GitHub PR, the extension detects it and shows PR metadata
2. **Extraction**: Content script navigates to "Files changed" tab and extracts all diffs
3. **Batching**: Files are intelligently batched to stay within token limits
4. **Review**: Each batch is sent to your configured LLM for analysis
5. **Aggregation**: Results are combined into a holistic report with severity classification
6. **Display**: The final report is shown in the extension popup with export options

## Installation

### From Source (Developer Mode)

1. **Clone or download** this repository:
   ```bash
   git clone https://github.com/yourusername/pr-code-review-ai.git
   cd pr-code-review-ai
   ```

2. **Open Chrome Extensions** page:
   - Navigate to `chrome://extensions/`
   - Or: Menu → More Tools → Extensions

3. **Enable Developer Mode**:
   - Toggle the "Developer mode" switch in the top right

4. **Load the extension**:
   - Click "Load unpacked"
   - Select the extension directory (containing `manifest.json`)

5. **Pin the extension** (optional):
   - Click the puzzle piece icon in the toolbar
   - Pin "PR Code Review AI" for easy access

## Configuration

### Setting Up Your LLM API

**Option 1: Via Options Page (Recommended)**
1. Right-click the extension icon → "Options"
2. Or go to `chrome://extensions/` → PR Code Review AI → "Details" → "Extension options"

**Option 2: Via Popup**
1. Click the extension icon to open the popup
2. Click the ⚙️ settings button in the top right

### Configure your LLM:

| Setting | Description | Example |
|---------|-------------|---------|
| API Endpoint | OpenAI-compatible endpoint | `https://api.openai.com/v1/chat/completions` |
| API Key | Your API key | `sk-...` |
| Model | Model identifier | `gpt-4o`, `gpt-4-turbo`, `claude-3-opus` |
| Max Tokens | Response limit | `4096` |

4. **Click "Save Settings"**

### Supported LLM Providers

The extension works with any OpenAI-compatible API:

- **OpenAI**: `https://api.openai.com/v1/chat/completions`
- **Azure OpenAI**: `https://{resource}.openai.azure.com/openai/deployments/{deployment}/chat/completions?api-version=2024-02-01`
- **Anthropic Claude** (via proxy): Use an OpenAI-compatible proxy
- **Local LLMs**: Ollama, LM Studio, etc. with OpenAI-compatible endpoints
- **Groq**: `https://api.groq.com/openai/v1/chat/completions`

## Usage

1. **Navigate to a GitHub Pull Request**
   - Example: `https://github.com/owner/repo/pull/123`

2. **Click the extension icon**
   - The extension will automatically detect the PR and display its info

3. **Click "Start Review"**
   - Watch the progress as files are extracted and analyzed

4. **Review the Report**
   - **Summary Tab**: Executive summary, risk score, severity counts
   - **Issues Tab**: Detailed list of all findings
   - **Files Tab**: Per-file breakdown

5. **Export** (optional)
   - Click "Export MD" for Markdown format
   - Click "Export JSON" for structured data

## Report Structure

### Severity Levels

| Level | Color | Description |
|-------|-------|-------------|
| 🔴 Critical | Red | Must fix before merge - bugs, security vulnerabilities |
| 🟠 High | Orange | Should fix - significant issues |
| 🟡 Medium | Yellow | Consider fixing - code quality concerns |
| 🔵 Low | Blue | Nice to have - minor improvements |
| ⚪ Info | Gray | Informational - observations |

### Issue Categories

- **Bug**: Logic errors, crashes, incorrect behavior
- **Security**: Vulnerabilities, unsafe practices
- **Performance**: Bottlenecks, inefficiencies
- **Maintainability**: Code quality, readability
- **Testing**: Missing coverage, test gaps
- **Design**: Architecture, patterns
- **Style**: Formatting, naming

### Risk Score

Based on issue severity counts:
- **Critical Risk**: Any critical issues
- **High Risk**: Multiple high issues or many medium
- **Medium Risk**: Some high or several medium issues
- **Low Risk**: Only low/info issues or none

## Permissions

The extension requests minimal permissions:

| Permission | Purpose |
|------------|---------|
| `activeTab` | Access current tab to detect PR pages |
| `scripting` | Inject content script for DOM extraction |
| `storage` | Store API settings locally |
| `host_permissions: github.com` | Required for content script to run |

**Privacy**: All data processing happens locally. Code is sent only to your configured LLM endpoint. No data is stored or sent elsewhere.

## Sharing the Extension

When distributing this extension to your team or others:

### For Users (Each Person Configures Their Own Key)
1. Share the extension folder or packaged `.crx` file
2. Each user installs the extension
3. Each user configures their own API credentials via the Options page
4. Credentials are stored locally on each user's device only

### For Organizations (Shared API Key)

**Option A: Team Documentation**
- Share the extension + a secure document with the API endpoint
- Users copy-paste the shared endpoint (no key in the extension itself)

**Option B: Pre-configured Settings (Not Recommended)**
- You could modify `popup.js` to include default values
- ⚠️ **Security Risk**: Anyone with the extension can extract the key

**Option C: Backend Proxy (Most Secure for Teams)**
- Deploy a simple proxy server that holds the API key
- Extension calls your proxy instead of the LLM directly
- Proxy forwards requests to the actual LLM
- Users only need the proxy URL (no API key needed)

### Security Best Practices
- ✅ Each user should use their own API key when possible
- ✅ Use organization-level API keys with spending limits
- ✅ Rotate keys periodically
- ❌ Never commit API keys to version control
- ❌ Never share keys in plain text via email/chat

## Architecture

```
pr-code-review-ai/
├── manifest.json         # Extension configuration (Manifest V3)
├── popup.html            # Extension popup UI
├── popup.js              # Popup logic and state management
├── content_script.js     # GitHub DOM extraction
├── background.js         # Service worker, LLM orchestration
├── utils/
│   └── llm-prompt.js     # LLM prompt templates
├── icons/                # Extension icons
└── README.md             # This file
```

### Key Components

**Content Script** (`content_script.js`)
- Runs on GitHub PR pages
- Extracts PR metadata (title, author, stats)
- Navigates to Files Changed tab
- Expands collapsed diffs
- Extracts diff content for each file
- Uses resilient selector strategies for DOM stability

**Background Service Worker** (`background.js`)
- Orchestrates the review process
- Creates file batches for token management
- Calls LLM API with review prompts
- Aggregates responses into final report
- Handles errors and retries

**Popup** (`popup.html`, `popup.js`)
- Displays PR information
- Shows review progress
- Renders final report with tabs
- Manages settings
- Handles export functionality

**Prompts** (`utils/llm-prompt.js`)
- System prompt for AI persona
- File review prompt template
- Aggregation prompt for summaries
- Security-focused review option

## Known Limitations

1. **GitHub UI Changes**: GitHub occasionally updates their DOM structure. The extension uses multiple fallback selectors but may need updates for major changes.

2. **Large PRs**: Very large PRs (100+ files) may take longer and consume more API tokens.

3. **Rate Limits**: LLM API rate limits apply based on your provider and plan.

4. **Binary Files**: Binary files are detected and skipped (cannot be analyzed).

5. **Private Repos**: Works on private repos if you're authenticated to GitHub.

6. **Lazy Loading**: Some GitHub UI lazy-loads content; the extension attempts to expand all content but may miss some in rare cases.

7. **Token Limits**: Very large files may be truncated to fit within model context limits.

## Troubleshooting

### "No Pull Request Detected"
- Ensure you're on a GitHub PR page (URL: `github.com/*/pull/*`)
- Refresh the page and try again

### "Failed to extract files"
- Make sure the PR has files changed
- Try navigating to the "Files changed" tab manually first
- Check browser console for errors

### "API error"
- Verify your API key is correct
- Check your API endpoint URL
- Ensure you have API credits/quota

### Extension not loading
- Check Chrome extensions page for errors
- Disable and re-enable the extension
- Reload the extension ("Update" button in developer mode)

## Development

### Local Development

1. Make changes to source files
2. Go to `chrome://extensions/`
3. Click the refresh icon on the extension card
4. Test on a GitHub PR

### Testing

Manual testing checklist:
- [ ] PR detection on various PR pages
- [ ] File extraction with different file types
- [ ] Large PR handling (50+ files)
- [ ] Error handling (invalid API key, network errors)
- [ ] Export functionality
- [ ] Settings persistence

### Future Enhancements

Planned features for future versions:
- [ ] GitLab support
- [ ] Bitbucket support
- [ ] Custom review prompts
- [ ] Review history
- [ ] Team sharing
- [ ] Inline comment suggestions
- [ ] GitHub Actions integration

## Contributing

Contributions welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

MIT License - see LICENSE file for details.

## Acknowledgments

- Built with Chrome Extension Manifest V3
- Uses modern async/await patterns
- Designed for extensibility to other git platforms

---

**Note**: This extension is not affiliated with GitHub or any LLM provider. Use responsibly and in accordance with your organization's policies.
