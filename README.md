# 🎮 Pleey - Community Game Platform

Community game platform with real-time experiences (quizzes and more) to energize events and animate communities.

## ✨ Features

- ✅ Multiple choice and true/false questions
- 👑 Complete admin interface
- 👥 User registration and authentication
- ⚡ Points based on accuracy AND response time
- 🏆 Live leaderboards with podium
- 🎨 Cyber Arcade design system (retro synthwave aesthetic)
- 🔄 Real-time with WebSockets
- 🌍 Multi-language support (English/French)

## Run Pleey

Install a published release with [Docker Compose or Helm](docs/technical/deployment/index.md).
Both use public Pleey images and a persistent database. Installation settings,
TLS and provider credentials are supplied by the administrator.

For local development, follow the [setup guide](docs/technical/development/index.md).
`make setup` starts the development installation at `http://pleey.localhost:8080`.
Development fixture accounts are listed in that guide and must not be used in production.

## Documentation

- [User guides](docs/usage/index.md)
- [Workspace and game launch](docs/usage/dashboard.md)
- [Installation](docs/technical/deployment/index.md)
- [Backup and recovery](docs/technical/deployment/recovery.md)
- [Contributing](CONTRIBUTING.md)
- [Technical documentation](docs/technical/architecture/index.md)

## 📜 License

MIT

## 👨‍💻 Author

Created with ❤️ for interactive learning
