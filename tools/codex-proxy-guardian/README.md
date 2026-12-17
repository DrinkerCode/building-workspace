# Codex Proxy Guardian

本机探测结果:

- Codex Desktop: `OpenAI.Codex_26.803.5235.0_x64__2p2nqsd0c76g0`
- Codex CLI path: `C:\Users\Administrator\AppData\Local\OpenAI\Codex\bin\cfac6bda2d141e07\codex.exe`
- 当前本地代理软件: `com.vortex.helper`
- 代理端口: `7897`
- Codex 本地转发: `127.0.0.1:15721` (`cc-switch`)
- 系统代理: 关闭

用法:

```powershell
.\install.ps1
.\codex-proxy-guardian.ps1 -Once
.\uninstall.ps1
```

配置文件:

- `codex-proxy-guardian.config.json`

默认策略:

- 优先读 `"%APPDATA%\\sdkdns\\vortex.json"`
- 其次读 `com.vortex.helper` 的实际监听端口
- 最后回退系统代理
- 仅给 Codex 进程注入代理环境变量，不改系统代理
