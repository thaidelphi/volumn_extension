---
description: Automatically commit and push changes to Git after editing code
---

# Auto-Push After Code Edits

Whenever you modify code, assets, or configuration files in this repository:

1. Run any relevant quick verification checks (e.g., JSON validation, `node --check`).
2. Confirm you are operating inside this project's own Git repository (`d:\@myproject1\Volumn_Extension\.git`) before committing or pushing — never operate on a parent directory's repository.
3. Stage, commit with a concise descriptive message, and push to the current remote branch (`git push`).
4. Do not commit secrets, credentials, or ignored temporary files.
5. Report the commit hash and push status concisely in the final response.
