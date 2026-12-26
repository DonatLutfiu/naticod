<picture><source media="(prefers-color-scheme: dark)" srcset="logo/logo-fond-sombre.svg"><img src="logo/logo-fond-clair.svg" alt="naticod" width="260"></picture>

[Français](README.md)

**Website: [naticod.vercel.app/en](https://naticod.vercel.app/en/)**

A code editor for iPad, with Claude Code. It opens in the browser, and your projects stay on your machine: your computer or a server (VPS).

![Naticod: files, code and the conversation with Claude](site/en/img/editeur.webp)

## What it does

- **Chat** with Claude Code: live replies, permissions, model choice, images, history
- **Editor** with project-wide search and underlined errors
- **Git**: changes line by line, then push with Claude
- **Live preview** of your site, including Next.js and React
- Full **terminal**
- Interface in English and French, following your browser

## What you need

- A Mac (macOS 13 or later) or Ubuntu or Debian Linux, with 4 GB of memory
- A Claude plan that includes Claude Code
- [Tailscale](https://tailscale.com/download) on the machine and on the iPad, to link them privately

There is no Windows version. Installing in WSL has not been tested, and installing on a real VPS has not been tried yet.

## Install

    curl -fsSL https://naticod.vercel.app/installer.sh | bash -s en

Don't run this command as root. When it finishes, `naticod address` gives you the address to open on the iPad. Other commands:

    naticod status | start | stop | restart | password | logs | uninstall

## Security

Naticod gives access to a full terminal on your machine. Keep it behind Tailscale and never open its port to the internet (don't turn on “Funnel”).

You sign in to Claude Code on your machine. Naticod runs that program unmodified and does not store your credentials. What Claude reads to answer you is sent to Anthropic, as with Claude Code on its own.

## Develop

- `editeur/`: the app. The interface text is written in French in the code, and English lives in `editeur/src/langue.js`.
- `site/`: the website and the connection page, as static files. On Vercel, choose `site` as the root directory, with no build step.
- `logo/`: the logo.

Code comments are in French.

## License

[MIT](LICENSE). The website's Figtree font has [its own license](site/police/LICENCE-figtree.txt).

Naticod is an independent project. It is not made or endorsed by Anthropic, Apple or Tailscale.
