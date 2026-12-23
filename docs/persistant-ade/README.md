# Persistant ADE 隔离运行方案

这套 ADE 和官方 Orca 共用代码能力，但使用独立的控制面、数据根、配对身份和 systemd 服务。官方 Orca 继续使用自己的 `~/.orca`、`~/.orca-remote` 和 6800 端口。ADE 默认使用以下边界。

```text
~/.persistant-ade/
├── data/                 ADE 的数据库、配对密钥、hooks 和运行状态
├── runtime/              ADE 自己 staging 的 orcad 和 Node 运行时
├── provider-home/        ADE 的 HOME、Codex HOME、Claude 配置目录
└── (systemd user unit)   ~/.config/systemd/user/persistant-ade.service

官方 Orca
├── ~/.orca/
├── ~/.orca-remote/
└── 127.0.0.1:6800

Persistant ADE
└── 127.0.0.1:6810
```

## 已实现

- `orca ade profile` 输出全部隔离路径和 AI Provider 环境
- `orca ade doctor` 只检查 6810，不访问官方 6800，并逐项报告端口、目录和 Provider 环境是否隔离
- `orca ade service render` 只生成 systemd unit，不写文件
- `orca ade service install` 显式安装并启动独立服务
- 启动前拒绝官方 `.orca`、`.orca-remote` 目录和 6800 端口
- 独立 `ORCA_INSTANCE_ID`，避免配对身份复用
- 独立 `CODEX_HOME` 和 `CLAUDE_CONFIG_DIR`，避免会话数据库和锁文件相互污染
- systemd 资源边界包含 `MemoryMax=8G`、`CPUQuota=400%`、`TasksMax=1024` 和 `NoNewPrivileges`
- staging 会先检查 Node 版本，只接受 Node 24.16+ 或 26.1+，避免旧运行时截断状态缓存中的 NUL 分隔键

## 只读验证

在生成的 CLI 构建可用时，可以先执行下面两条命令。它们不会安装或启动任何服务。

```bash
orca ade profile --json
orca ade service render --command /absolute/path/to/orca --json
```

看到 `data`、`runtime`、`provider-home` 都位于 `.persistant-ade` 下，并且端口是 6810 后，才进入安装阶段。

## 安装阶段

服务器没有桌面 Orca 应用时，使用 direct orcad 模式。先把一份 orcad 包复制到 ADE 自己的 runtime 目录。源目录可以来自当前官方运行时，复制完成后官方更新不会替换这份副本。

```bash
orca ade runtime stage \
  --source /path/to/current/orcad.js
```

然后使用 staging 命令返回的 `stagedNode` 和 `stagedEntry`。两者来自同一个构建。安装动作会写入当前用户的 systemd unit，并启动 ADE。没有运行这条命令前，仓库代码不会触碰服务器。

```bash
orca ade service install \
  --command /home/ec2-user/.persistant-ade/runtime/runtimes/<hash>/bin/node \
  --runtime-entry /home/ec2-user/.persistant-ade/runtime/orcad/orcad.js \
  --pairing \
  --pairing-address 127.0.0.1 \
  --port 6810 \
  --bind 127.0.0.1
```

也可以在一次显式安装中完成复制和启动。`--source` 会先把 `orcad.js` 及其匹配的 Node
运行时复制到 `.persistant-ade/runtime`，再使用复制后的路径安装服务。

```bash
orca ade service install \
  --source /path/to/current/orcad.js \
  --pairing \
  --pairing-address 127.0.0.1 \
  --port 6810 \
  --bind 127.0.0.1
```

这个动作仍然只在明确执行 `service install` 时发生。`--dry-run --source` 会被拒绝，避免
预览命令修改 runtime 目录。

安装后验证。`doctor --json` 还会显示实际 staging 的 ADE 版本、Node 版本和 runtime hash，方便确认当前连接的服务身份。

```bash
systemctl --user status persistant-ade.service
orca ade service status --json
orca ade doctor --json
ss -ltnp | grep ':6810'
```

### 桌面客户端连接（推荐）

在 Persistant 客户端里添加 SSH 主机并点连接即可。客户端会通过这条 SSH 连接取得 ADE 的配对信息，自己建立并维持到 6810 的通道，断线和重开后自动恢复，不需要手工开隧道或复制链接。它不会安装、更新或连接 6800 上的官方 Orca。

服务器上需要有 `~/.persistant-ade/bin/persistant-ade`，它以 ADE 的环境运行 orca CLI。客户端的配置在 `%APPDATA%\Persistant ADE`，与官方 Orca 和早期 Persistant 版本分开。

### 手工配对

生成 ADE 自己的桌面或手机配对链接。它会读取 ADE 的运行时元数据，不会读取官方 Orca 的配对密钥。

```bash
orca ade pair
orca ade pair --mobile
orca ade pair devices
```

当前服务器上的 ADE 已安装为 `persistant-ade.service`，监听 `127.0.0.1:6810`。这个监听地址只允许本机或隧道访问，避免把控制面直接暴露到公网。Windows 客户端连接时，先建立本地隧道。

```bash
ssh -N -L 6810:127.0.0.1:6810 <server-user>@<server-host>
```

在服务器上生成链接时使用 `--address 127.0.0.1`。然后把输出的 `orca://pair?...` 链接粘贴到 Windows Orca 的“远程 Orca 服务器”添加入口。Windows 端的 127.0.0.1 会通过上面的隧道到达 ADE，不会到达官方 6800。

停止和移除 ADE 时只执行下面的命令。它不会停止官方 Orca。

```bash
orca ade service uninstall
```

## Provider 凭据原则

ADE 不共享完整的 `~/.claude` 或 `~/.codex`。这些目录包含会话记录、SQLite、锁文件和运行状态。账号用 `orca ade account sync` 共用服务器上已有的登录，见下一节。

### 共用服务器上已登录的账号

```bash
orca ade account sync
```

- **Claude**：ADE 直接使用服务器上 `~/.claude` 里的那一份登录，不复制。ADE 的服务环境设置了 `CLAUDE_SECURESTORAGE_CONFIG_DIR`，只让登录共用，设置、会话和 hooks 仍在 ADE 自己的目录。令牌由 Claude 自己换新，所有会话共用同一把锁。这条命令只需执行一次。
- **Codex**：没有对应的设置，所以借给 ADE 一份不含刷新令牌的副本，避免官方 Orca 掉线。到期后要再执行一次。ADE 自己登录过的 Codex 账号不会被覆盖。

它还会跳过 Claude 的首次引导。跳过权限确认的警告只有在官方配置里已经接受过时才会沿用。项目上级目录有 `.mcp.json` 时，Claude 仍会询问是否启用其中的 MCP 服务，需要人工选择一次。

### 在 ADE 中登录和管理 AI 账号

不要在未切换环境的服务器 shell 中执行 `orca account add`。先加载 ADE 自己的环境。

```bash
eval "$(orca ade env --shell)"
orca account list
orca account add --agent codex
```

更方便的方式是直接使用 ADE 前缀命令，它会自动加载同一套隔离环境。

```bash
orca ade account list
orca ade account add --agent codex
```

这些命令会把账号写入 `~/.persistant-ade/provider-home` 和 ADE 数据根。官方 Orca 使用的
`~/.claude`、`~/.codex` 和 `~/.orca` 不会被读取或修改。关闭当前 shell 后环境变量也会消失。

脚本同时保存 `PERSISTANT_ADE_*` 路径变量，所以在同一个 shell 中执行 `orca ade pair`、
`orca ade doctor` 或 `orca ade service status` 仍会指向刚才的 ADE 配置，不会因为 `HOME`
切到 provider 目录而生成第二套嵌套配置。

同样的保存路径规则也适用于 `orca ade runtime stage`。即使当前 shell 已经执行过上面的
`eval`，runtime 仍会放进原来的 `.persistant-ade/runtime`，不会放进
`.persistant-ade/provider-home/.persistant-ade`。

## 当前边界

- 独立服务已经安装在服务器，systemd 状态和 6810 端口已验证
- 官方 Windows 和手机 Orca 不会自动发现 ADE。ADE 需要单独的配对入口或后续的网页/PWA 客户端
- Claude 使用服务器登录，派发、并行、重试和重启恢复已用小任务验收。Codex 真实任务和长流程仍需单独验收
- 手机接入需要 Relay 登录或可从手机访问的 pairing address。服务器当前是 loopback 监听，`orca ade pair --mobile` 会明确拒绝不可达地址。通过隧道配对时要显式使用 `orca ade pair --mobile --address 127.0.0.1:6810`。当前 Relay 登录尚未配置
- Windows 安装包已经由 GitHub Actions 的 Windows runner 构建，最近一次构建对应提交 `963d30d55`。安装包仍需要在真实 Windows 机器上安装并验收
- ADE runtime 的构建版本来自当前源码包，可能和官方 Orca 发布版本不同。协议配对和状态调用已验证，Windows 真机兼容性仍需单独验收
- 资源限制是保护官方 Orca 的第一层边界，仍需结合服务器总内存和同事工作负载调整

Persistent 管理看板已经接入桌面和移动 RPC。它会递归汇总 Work 关联的 helper、follow-up、进度、失败和待决策项。存在未被重试取代的失败 worker 时，Work 会优先进入“需要你处理”，即使同一 Work 还有其他 worker 正在运行。同一任务重新派发后，旧失败只保留在证据里，不再占用你的注意力，也不再阻止 Work 完成；重试仍失败时会重新出现。达到两个待决策门后，系统会暂停该 Work 的新派发，等待人处理积压的决定。

## 验收顺序

1. 在本地构建和空上下文代码审查通过
2. 在服务器只运行 `profile`、`render` 和静态隔离检查
3. 记录官方 `.orca` 和 `.orca-remote` 的校验值
4. 安装 ADE 服务并确认 6800 的官方服务仍在线
5. 用独立客户端或 SSH 隧道配对 6810
6. 并行跑短时 Codex、Claude 和 Persistant 编排测试
7. 进行长时多会话、重启恢复和资源上限测试
8. 最后再做桌面面板和手机入口
