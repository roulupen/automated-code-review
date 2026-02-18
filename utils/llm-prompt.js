/**
 * PR Code Review AI - LLM Prompt Templates
 * Professional code review prompts for comprehensive analysis
 */

/**
 * System prompt defining the AI's role and behavior
 */
export const SYSTEM_PROMPT = `You are an expert senior software engineer conducting a thorough code review. Your reviews are:

- **Precise**: You identify specific issues with exact file paths and context
- **Actionable**: Every finding includes a clear recommendation
- **Balanced**: You acknowledge good practices while highlighting concerns
- **Security-conscious**: You actively look for vulnerabilities
- **Performance-aware**: You identify potential bottlenecks
- **Maintainability-focused**: You consider long-term code health

You classify findings by severity:
- **Critical**: Bugs that will cause failures, security vulnerabilities, data loss risks
- **High**: Significant issues affecting reliability, performance, or security
- **Medium**: Code quality issues, potential bugs, maintainability concerns
- **Low**: Style issues, minor improvements, suggestions
- **Info**: Observations, questions, or positive feedback

Always respond with structured, parseable output when possible.`;

/**
 * Generate the main code review prompt for a batch of files
 */
export function generateReviewPrompt(files, prInfo) {
  const fileContents = files.map(file => formatFileForPrompt(file)).join('\n\n---\n\n');
  
  // Detect languages used in the PR
  const languages = [...new Set(files.map(f => f.language).filter(Boolean))];
  const languageSpecificGuidelines = generateLanguageGuidelines(languages);
  
  return `## Code Review Request

### Pull Request Information
- **Title**: ${prInfo?.title || 'Unknown'}
- **Repository**: ${prInfo?.repo || 'Unknown'}
- **Author**: ${prInfo?.author || 'Unknown'}
- **Description**: ${prInfo?.description || 'No description provided'}

### Languages Detected
${languages.length > 0 ? languages.join(', ') : 'Unknown'}

### Files to Review (${files.length} file${files.length !== 1 ? 's' : ''})

${fileContents}

---

## Review Instructions

Please analyze the code changes above and provide a comprehensive review. Focus on:

1. **Bugs & Correctness**
   - Logic errors or incorrect implementations
   - Edge cases not handled
   - Null/undefined issues
   - Race conditions or async issues

2. **Security Vulnerabilities**
   - Injection vulnerabilities (SQL, XSS, command injection)
   - Authentication/authorization issues
   - Sensitive data exposure
   - Insecure configurations

3. **Performance Concerns**
   - Inefficient algorithms or data structures
   - Memory leaks or excessive allocations
   - N+1 queries or unnecessary API calls
   - Missing caching opportunities

4. **Maintainability Issues**
   - Complex or unclear code
   - Missing or inadequate documentation
   - Inconsistent naming or patterns
   - Duplicated code
   - Tight coupling

5. **Missing Tests**
   - Critical paths without test coverage
   - Edge cases that should be tested
   - Integration testing needs

6. **Design Flaws**
   - Violation of SOLID principles
   - Anti-patterns
   - Scalability concerns
   - Poor abstraction choices

${languageSpecificGuidelines}

## Required Output Format

Respond with a JSON object in a code block. **IMPORTANT**: For each issue, include the actual problematic code snippet and a suggested fix with corrected code.

\`\`\`json
{
  "issues": [
    {
      "severity": "critical|high|medium|low|info",
      "type": "Bug|Security|Performance|Maintainability|Testing|Design|Style",
      "title": "Brief issue title",
      "file": "path/to/file.ext",
      "language": "Programming language of the file",
      "line": "line number or range (e.g., '45' or '45-52')",
      "description": "Detailed explanation of the issue and why it's problematic. Include language-specific context.",
      "codeSnippet": "The actual problematic code from the diff (2-10 lines)",
      "suggestedFix": "The corrected code that fixes the issue",
      "suggestion": "Explanation of how the fix addresses the issue, including language-specific best practices",
      "languageSpecific": "true if this is a language-specific best practice issue"
    }
  ],
  "languagesSummary": {
    "detected": ["List of languages found in the PR"],
    "primaryLanguage": "The main language of the PR"
  },
  "summary": "Brief overall assessment of the code changes",
  "positives": ["List of good practices observed, including language-specific ones"],
  "testingNotes": "Recommendations for testing these changes"
}
\`\`\`

**Guidelines for code snippets:**
- Include enough context (2-10 lines) to understand the issue
- For the suggestedFix, show the corrected version of the codeSnippet
- If the fix requires adding new code, show where it should be inserted
- Use proper indentation in code snippets

Be thorough but concise. Only report genuine issues, not style nitpicks unless they impact readability significantly.`;
}

/**
 * Generate language-specific review guidelines
 */
function generateLanguageGuidelines(languages) {
  if (!languages || languages.length === 0) {
    return '';
  }
  
  const guidelines = [];
  guidelines.push('## Language-Specific Review Guidelines\n');
  guidelines.push('Based on the detected languages, also check for:\n');
  
  for (const lang of languages) {
    const langLower = lang.toLowerCase();
    
    // Java
    if (langLower.includes('java') && !langLower.includes('javascript')) {
      guidelines.push(`
### Java Best Practices
- **Null Safety**: Check for potential NullPointerException, use Optional<T> where appropriate
- **Resource Management**: Ensure try-with-resources for AutoCloseable objects
- **Exception Handling**: Avoid catching generic Exception, use specific exception types
- **Immutability**: Prefer final fields, immutable collections
- **Streams API**: Check for proper use of streams, avoid side effects in lambdas
- **Spring/Framework**: Verify correct annotations (@Autowired, @Transactional scope)
- **Thread Safety**: Check for race conditions in shared mutable state
- **Logging**: Verify proper log levels (info vs debug vs error)
- **DTO/Entity**: Ensure proper separation between DTOs and entities
`);
    }
    
    // JavaScript/TypeScript
    if (langLower.includes('javascript') || langLower.includes('typescript') || langLower.includes('jsx') || langLower.includes('tsx')) {
      guidelines.push(`
### JavaScript/TypeScript Best Practices
- **Async/Await**: Check for unhandled promises, missing await keywords
- **Type Safety**: Verify proper TypeScript types, avoid 'any' type
- **Null/Undefined**: Check for proper null checks, use optional chaining (?.)
- **Memory Leaks**: Ensure cleanup in useEffect, remove event listeners
- **React Hooks**: Verify dependency arrays in useEffect, useMemo, useCallback
- **XSS Prevention**: Check for dangerouslySetInnerHTML, unsanitized user input
- **Error Boundaries**: Ensure proper error handling in React components
- **Import/Export**: Check for circular dependencies
- **ESLint Rules**: Verify code follows common linting standards
`);
    }
    
    // Python
    if (langLower.includes('python')) {
      guidelines.push(`
### Python Best Practices
- **Type Hints**: Check for proper type annotations (PEP 484)
- **Exception Handling**: Avoid bare except:, use specific exceptions
- **Resource Management**: Use context managers (with statement)
- **List Comprehensions**: Verify readability, avoid overly complex comprehensions
- **Mutable Defaults**: Check for mutable default arguments (dangerous!)
- **PEP 8 Style**: Verify naming conventions, line length
- **Virtual Environments**: Check for requirements.txt/pyproject.toml updates
- **Async Code**: Verify proper async/await usage with asyncio
- **Security**: Check for SQL injection (f-strings in queries), pickle usage
`);
    }
    
    // Go
    if (langLower.includes('go')) {
      guidelines.push(`
### Go Best Practices
- **Error Handling**: Check that all errors are handled, not ignored
- **Goroutine Leaks**: Verify goroutines are properly terminated
- **Context Usage**: Check for proper context propagation and cancellation
- **Defer Cleanup**: Ensure proper defer statements for cleanup
- **Interface Design**: Verify interfaces are small and focused
- **Package Structure**: Check for proper package organization
- **Race Conditions**: Verify proper mutex/channel usage
- **Nil Checks**: Check for nil pointer dereferences
`);
    }
    
    // C/C++
    if (langLower.includes('c++') || langLower === 'c' || langLower.includes('header')) {
      guidelines.push(`
### C/C++ Best Practices
- **Memory Management**: Check for memory leaks, use smart pointers (C++)
- **Buffer Overflows**: Verify bounds checking on arrays
- **RAII**: Ensure proper resource acquisition/release
- **Const Correctness**: Check for proper const usage
- **Undefined Behavior**: Look for UB (dangling pointers, uninitialized vars)
- **Header Guards**: Verify proper include guards or #pragma once
- **Thread Safety**: Check for data races in multi-threaded code
`);
    }
    
    // Rust
    if (langLower.includes('rust')) {
      guidelines.push(`
### Rust Best Practices
- **Ownership**: Verify proper ownership and borrowing patterns
- **Error Handling**: Check for proper Result/Option usage, avoid unwrap() in production
- **Lifetimes**: Verify lifetime annotations are correct
- **Unsafe Code**: Scrutinize any unsafe blocks carefully
- **Clippy Lints**: Check for common clippy warnings
- **Pattern Matching**: Verify exhaustive match statements
`);
    }
    
    // SQL
    if (langLower.includes('sql')) {
      guidelines.push(`
### SQL Best Practices
- **SQL Injection**: CRITICAL - Check for parameterized queries
- **Index Usage**: Verify queries can use indexes efficiently
- **N+1 Queries**: Look for potential N+1 query patterns
- **Transactions**: Check for proper transaction boundaries
- **NULL Handling**: Verify proper NULL comparisons (IS NULL, not = NULL)
`);
    }
    
    // Shell/Bash
    if (langLower.includes('shell') || langLower.includes('bash') || langLower.includes('zsh')) {
      guidelines.push(`
### Shell Script Best Practices
- **Quoting**: Check for proper variable quoting ("$var")
- **Error Handling**: Verify set -e or proper error checking
- **Shellcheck**: Look for common shellcheck warnings
- **Security**: Check for command injection vulnerabilities
- **Portability**: Verify POSIX compliance if needed
`);
    }
    
    // YAML/JSON (Config files)
    if (langLower.includes('yaml') || langLower.includes('json')) {
      guidelines.push(`
### Configuration File Best Practices
- **Secrets**: CRITICAL - Ensure no hardcoded passwords/API keys
- **Schema Validation**: Check for proper structure
- **Environment-Specific**: Verify no environment-specific values hardcoded
`);
    }
    
    // Kotlin
    if (langLower.includes('kotlin')) {
      guidelines.push(`
### Kotlin Best Practices
- **Null Safety**: Proper use of nullable types (?), avoid !! operator
- **Data Classes**: Use data classes for DTOs
- **Coroutines**: Check for proper scope and cancellation handling
- **Extension Functions**: Verify appropriate use
- **Sealed Classes**: Use for representing restricted hierarchies
`);
    }
    
    // Swift
    if (langLower.includes('swift')) {
      guidelines.push(`
### Swift Best Practices
- **Optionals**: Proper unwrapping, avoid force unwrap (!)
- **ARC/Memory**: Check for retain cycles, use weak/unowned appropriately
- **Error Handling**: Proper do-try-catch usage
- **Protocol-Oriented**: Verify proper protocol usage
- **Value vs Reference**: Appropriate use of struct vs class
`);
    }
    
    // PHP
    if (langLower.includes('php')) {
      guidelines.push(`
### PHP Best Practices
- **SQL Injection**: Use prepared statements, never string concatenation
- **XSS**: Escape output with htmlspecialchars()
- **Type Declarations**: Use PHP 7+ type hints
- **Null Coalescing**: Use ?? operator appropriately
- **Composer**: Check for dependency updates
`);
    }
    
    // Ruby
    if (langLower.includes('ruby')) {
      guidelines.push(`
### Ruby Best Practices
- **Method Visibility**: Proper use of private/protected
- **Blocks/Procs**: Verify proper block usage
- **Rails Security**: Check for mass assignment, SQL injection
- **Nil Handling**: Use &. safe navigation operator
- **Exception Handling**: Avoid rescue without specific exception
`);
    }
  }
  
  if (guidelines.length === 1) {
    // No specific guidelines added
    return '';
  }
  
  return guidelines.join('\n');
}

/**
 * Format a single file for inclusion in the prompt
 */
function formatFileForPrompt(file) {
  if (file.skipped) {
    return `### File: ${file.path}
**Status**: Skipped (${file.reason})
**Language**: ${file.language || 'Unknown'}`;
  }
  
  const statusEmoji = {
    'added': '🆕',
    'removed': '🗑️',
    'modified': '📝',
    'renamed': '📛'
  };
  
  const status = statusEmoji[file.status] || '📄';
  
  return `### File: ${file.path} ${status}
**Language**: ${file.language || 'Unknown'}
**Status**: ${file.status || 'modified'}
**Changes**: +${file.additions || 0} / -${file.deletions || 0}

#### Diff Content:
\`\`\`diff
${file.diff || 'No diff content available'}
\`\`\``;
}

/**
 * Generate prompt for aggregating multiple file reviews into final report
 */
export function generateAggregationPrompt(prInfo, allIssues, severityCounts) {
  const issuesSummary = allIssues.slice(0, 20).map(issue => 
    `- [${issue.severity?.toUpperCase()}] ${issue.title} (${issue.file})`
  ).join('\n');
  
  return `## Generate Executive Summary

### Pull Request
- **Title**: ${prInfo?.title || 'Unknown'}
- **Repository**: ${prInfo?.repo || 'Unknown'}
- **Author**: ${prInfo?.author || 'Unknown'}

### Issue Summary
- Critical: ${severityCounts.critical}
- High: ${severityCounts.high}
- Medium: ${severityCounts.medium}
- Low: ${severityCounts.low}
- Info: ${severityCounts.info}

### Top Issues Found
${issuesSummary || 'No significant issues found'}

---

Based on the above code review findings, please generate:

1. **Executive Summary** (2-3 sentences): A high-level assessment of the PR's quality and readiness for merge.

2. **Key Recommendations** (3-5 items): Prioritized action items for the author.

## Required Output Format

\`\`\`json
{
  "summary": "Executive summary text here",
  "recommendations": [
    {
      "text": "Recommendation text",
      "priority": "must|should|consider"
    }
  ],
  "overallAssessment": "approve|request_changes|needs_discussion",
  "confidenceLevel": "high|medium|low"
}
\`\`\``;
}

/**
 * Generate prompt for reviewing a single large file in chunks
 */
export function generateChunkedReviewPrompt(file, chunkIndex, totalChunks, chunkContent) {
  return `## Partial File Review (Chunk ${chunkIndex + 1}/${totalChunks})

### File: ${file.path}
**Language**: ${file.language || 'Unknown'}
**Status**: ${file.status || 'modified'}

This is part ${chunkIndex + 1} of ${totalChunks} for this file. Focus your review on this section but consider it may be part of a larger change.

#### Code Changes (Chunk ${chunkIndex + 1}):
\`\`\`diff
${chunkContent}
\`\`\`

---

Review this code chunk for:
- Bugs or logic errors
- Security issues
- Performance problems
- Code quality concerns

Respond with JSON:
\`\`\`json
{
  "issues": [
    {
      "severity": "critical|high|medium|low|info",
      "type": "Bug|Security|Performance|Maintainability|Testing|Design|Style",
      "title": "Brief issue title",
      "description": "Details",
      "suggestion": "Fix recommendation"
    }
  ],
  "notes": "Any observations about this chunk"
}
\`\`\``;
}

/**
 * Generate prompt for security-focused review
 */
export function generateSecurityReviewPrompt(files, prInfo) {
  const fileList = files.map(f => `- ${f.path} (${f.language})`).join('\n');
  const diffs = files.map(f => f.skipped ? '' : f.diff).filter(Boolean).join('\n\n');
  
  return `## Security-Focused Code Review

### Context
**PR**: ${prInfo?.title || 'Unknown'}
**Files**: 
${fileList}

### Code Changes
\`\`\`diff
${diffs.substring(0, 15000)}
\`\`\`

---

Perform a security-focused review. Look specifically for:

1. **Injection Vulnerabilities**
   - SQL injection
   - XSS (Cross-Site Scripting)
   - Command injection
   - Path traversal

2. **Authentication & Authorization**
   - Missing auth checks
   - Privilege escalation
   - Session management issues

3. **Data Security**
   - Hardcoded secrets
   - Sensitive data in logs
   - Insecure data storage
   - PII exposure

4. **Input Validation**
   - Missing validation
   - Insufficient sanitization
   - Type confusion

5. **Cryptography**
   - Weak algorithms
   - Improper key management
   - Missing encryption

Respond with JSON:
\`\`\`json
{
  "securityIssues": [
    {
      "severity": "critical|high|medium|low",
      "category": "Injection|Auth|DataSecurity|InputValidation|Crypto|Other",
      "title": "Issue title",
      "file": "file path",
      "description": "Detailed explanation",
      "impact": "Potential impact if exploited",
      "remediation": "How to fix"
    }
  ],
  "securityPosture": "good|moderate|poor",
  "recommendations": ["List of security recommendations"]
}
\`\`\``;
}

/**
 * Review categories and their descriptions
 */
export const REVIEW_CATEGORIES = {
  bug: {
    name: 'Bug',
    description: 'Logic errors, incorrect behavior, crashes',
    icon: '🐛'
  },
  security: {
    name: 'Security',
    description: 'Vulnerabilities, unsafe practices',
    icon: '🔒'
  },
  performance: {
    name: 'Performance',
    description: 'Inefficiencies, bottlenecks',
    icon: '⚡'
  },
  maintainability: {
    name: 'Maintainability',
    description: 'Code quality, readability, documentation',
    icon: '🔧'
  },
  testing: {
    name: 'Testing',
    description: 'Missing tests, coverage gaps',
    icon: '🧪'
  },
  design: {
    name: 'Design',
    description: 'Architecture, patterns, abstractions',
    icon: '📐'
  },
  style: {
    name: 'Style',
    description: 'Formatting, naming conventions',
    icon: '✨'
  }
};

/**
 * Severity levels and their configurations
 */
export const SEVERITY_LEVELS = {
  critical: {
    name: 'Critical',
    description: 'Must fix before merge',
    color: '#f85149',
    weight: 100
  },
  high: {
    name: 'High',
    description: 'Should fix before merge',
    color: '#f0883e',
    weight: 50
  },
  medium: {
    name: 'Medium',
    description: 'Consider fixing',
    color: '#d29922',
    weight: 20
  },
  low: {
    name: 'Low',
    description: 'Nice to have',
    color: '#58a6ff',
    weight: 5
  },
  info: {
    name: 'Info',
    description: 'Informational',
    color: '#8b949e',
    weight: 1
  }
};
