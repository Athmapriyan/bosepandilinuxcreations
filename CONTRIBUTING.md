# Contributing to Bose Pandi Linux Creations

Thank you for your interest in contributing to **Bose Pandi Linux Creations**!

To keep all Linux utilities and GNOME Shell extensions reliable and safe, **direct write access is closed by default**. Becoming an official contributor requires either **contacting the maintainer directly** or **having your Pull Request reviewed and approved**.

---

## How to Become a Contributor

### Option 1: Submit Work for Review (Recommended)
1. **Fork** this repository to your GitHub account.
2. Check out the specific application branch you want to improve (for example, `sysmon-lite`, `face-unlock-hud`, `touchscreen-toggle`, `oled-panel-shift`, or `g-helper-linux`).
3. Create a feature branch from that application branch.
4. Make and test your changes on Linux.
5. Open a **Pull Request** targeting that application branch (do **not** target `main` for application code unless updating repository-wide documentation).
6. Wait for **@Athmapriyan** (`CODEOWNERS` maintainer) to review, test, and approve your work. Once your work is verified, you may be invited as a repository collaborator/contributor.

### Option 2: Contact the Maintainer Directly
If you want to collaborate on an existing app or propose a new Linux tool:
- **Open a GitHub Issue** using the **Request Contributor Access** template (`contributor-request.md`).
- Or **email directly**: `kannanathu07@gmail.com`

Please include:
- Your **GitHub username**
- Which **application branch** (or new Linux app idea) you want to work on
- Links to any **previous Linux/GNOME/Python/GJS work** or a short summary of what you plan to build

---

## Review Policy

- All Pull Requests require explicit approval from **@Athmapriyan** before merging.
- Ensure changes remain lightweight, avoid unnecessary external dependencies, and preserve hardware safety (especially kernel `sysfs` / `hwmon` / Wayland compositor interactions).
