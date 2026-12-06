# NOVA BETA 0.6.1

Windows desktop browser based on Electron. Messaging and Discord chat have been removed. Browser profiles and the Owner Panel ban are local to one PC.

## GitHub Releases and updates

This project targets `https://github.com/salchowtamino758-ui/NOVA-BETA`. Pushing the project to `main` triggers the included GitHub Actions workflow. It tags the current `package.json` version, builds a Windows NSIS installer, and publishes the installer and update metadata to GitHub Releases. For later versions, increase `package.json`'s version and push the update to `main`.

## Owner Panel limit

Without a shared online account service, the Owner Panel can only lock the profile on that same PC. It cannot identify or ban a person across other computers or stop someone from reinstalling a local copy. GitHub Releases hosts app updates; it does not provide global user identity or bans.
