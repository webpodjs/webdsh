# @webdsh/dsh-github

GitHub sign-in for WebDSH: the user signs in to GitHub once, on the page, and git in the pod pushes to and pulls from github.com with that account, commits with its name and email, and so does a WebCode opened on the pod.

| Half | What it does |
|---|---|
| Host (`src/host`) | Registers the account with DeepSeek Harness's connector account registry (`ctx.connectorAccounts`), which shows it on the Plugins page and runs its operations: `check`, `connect` (GitHub's device code flow) and `disconnect`. Keeps the token in the credentials record `webdsh-github/account` (`ctx.credentials`, which in WebDSH is the page's vault: [credentials-browser](../credentials-browser)). Serves git's credential helper and sets git's identity (below). |
| Client (`src/client`) | A Settings page, GitHub, that shows the account's section (the registry's `connector.account` Factory): its status, Sign in to GitHub, the code to enter on GitHub while the sign-in waits, Switch account and Sign out. |

## Signing in

Sign in to GitHub (Settings, GitHub, or the activation prompt on the Plugins page) asks GitHub for a device code and opens `https://github.com/login/device` in a new tab. The section shows the code to enter there; once the user has entered it and authorized the app, the Host gets the token, reads the account (`api.github.com/user`) and stores both in the vault. The scopes asked for are `repo`, `workflow`, `user:email` and `read:user`, the ones VS Code's GitHub extension asks for, so that the account can be handed to WebCode as its GitHub session.

github.com's device endpoints send no CORS headers, so the Host reaches them through the site's proxy, `/_auth/github/` on the page's origin (`deploy/src/auth.js`, a copy of WebCode's), which also puts the site's OAuth app in (`GITHUB_CLIENT_ID` of the Worker). The page tells the Host where it is (`WEBDSH_GITHUB_AUTH`): its own origin's over HTTPS, else the deployed site's, https://dsh.webpod.top/_auth/github (from a dev server: the pod's loopback is its own). Every request is the pod's network, the browser's `fetch()`, from the execution origin.

Each browser that opens the Client checks the account (`api.github.com/user`): a token GitHub refuses shows as "sign in again"; when GitHub cannot be reached, the account kept is shown as signed in, not checked. Sign out deletes the record. The authorization stays on GitHub until the user revokes it there (Settings, Applications).

## git

- **Credentials**: the plugin writes a helper script, `~/.webdsh/git-credential-github.mjs`, and names it in git's global config for `https://github.com` only (`credential.https://github.com.helper = !node "<the script>"`: node runs it, so it needs no executable bit). git runs it as a host process when it needs credentials for github.com; it asks the Host over a unix socket beside it (`~/.webdsh/github.sock`), and the Host answers with the account's login and token, read from the vault for that request. Signed out, or with no Host, the helper answers nothing and git goes on to its other ways of asking. When GitHub refuses what the helper gave (`erase`), the Host checks the account.
- **Identity**: signing in sets `user.name` (the profile's name, else the login) and `user.email` (the profile's public email, else GitHub's no-reply address of the account, `<id>+<login>@users.noreply.github.com`, which keeps a private address out of commits) in git's global config, each only where it is not set or is what an earlier sign-in set: a value the user set stays. Signing out removes the values the sign-in set, where they are still its own. The record keeps which ones they are.
- **Remotes**: git reaches github.com, gitlab.com and bitbucket.org through the site's CORS proxy (`/_proxy`, `deploy/src/proxy/`; the page's `network` boot option, `web/src/network.ts`).

What is on the pod's disk is no secret: the helper script, the socket and git's config. The token is in the page's vault, and in the Host's memory only while one request uses it. Any process of the pod can still ask git for it (`git credential fill`), as on a desktop with a credential helper: the agent's commands can push with it.

## WebCode

A WebCode opened on the page's pod (Open in WebCode) runs git in this pod, with this config: its Source Control pushes and pulls with the account while WebDSH's page (and its Host) runs. Open in WebCode also gives WebCode's tab the account as its GitHub session (`packages/open-in-webcode`), kept in that tab's memory: its Accounts menu and VS Code's GitHub extension have it.

## Configuration

```yaml
- id: webdsh-github
  name: '@webdsh/dsh-github'
  config:
    authEndpoint: ''      # the device flow's proxy; empty: WEBDSH_GITHUB_AUTH, else https://dsh.webpod.top/_auth/github
    helperDirectory: ''   # where the helper and its socket go; empty: ~/.webdsh
    git: true             # false: no helper, no identity; the account only
```

## Limits

- One account, for github.com. GitHub Enterprise and other hosts are not signed in.
- Switch account signs in with the account the browser is signed in to on github.com: switch there first.
- The browser may block the GitHub tab that opens after the code arrives; the section's Open GitHub button opens it again.
- git's helper needs the Host: in a tab where another tab holds the pod, and once the page has closed, git asks as it would without one.

## Build and test

```sh
npm install
npm run build       # lib/index.js (Host), lib/client.js (Client bundle)
npm test            # the device flow, the account, the helper with the system's git, the Client bundle
npm run typecheck
```
