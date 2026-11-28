# fszyszkv.dev

A static, zero-build-step developer portfolio for GitHub Pages. Edit `portfolio.json` to update profile details, projects and learning credentials. Projects are only displayed when their status is `Completed`; certificates are only displayed when their status is `Earned`. Planned projects and in-progress learning entries can stay in the data file until they are finished.

## Connect your Discord presence

1. In Discord, enable Developer Mode, right-click your profile and choose **Copy User ID**.
2. Paste the 18-digit ID as the `discordUserId` value in `portfolio.json`. Leave it as an empty string to show the polished static profile instead.
3. Join the [Lanyard Discord server](https://discord.gg/lanyard). The portfolio subscribes to your public presence through Lanyard when the site is open.

## Add projects or certificates

Edit `portfolio.json` and add an object to `projects` or `certificates`, following the existing entries. Projects use `title`, `category` (`java`, `web-dev`, or `discord-bot`), `categoryLabel`, `status`, `description`, `tags`, `repoUrl` and `demoUrl`. Leave a link empty to omit that action.

Certificates use `issuer`, `title`, `category`, `status` (`Earned` or `In Progress`) and `verifyUrl`. Use **Earned** only after completing the credential, and link to its individual verification page when available.

## Enable GitHub Pages

Open the repository **Settings → Pages**. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and the `/ (root)` folder, then save. The site is served directly from these files; no build command or package manager is required.
