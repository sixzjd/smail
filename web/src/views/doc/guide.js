const root = 'https://github.com/sixzjd/smail'
export const links = {
  repo: root,
  bridge: root + '/tree/main/bridge',
  turnstile: 'https://developers.cloudflare.com/turnstile/get-started/',
  routing: 'https://developers.cloudflare.com/email-service/get-started/route-emails/',
  resend: 'https://resend.com/docs/dashboard/domains/introduction',
  secrets: 'https://developers.cloudflare.com/workers/configuration/secrets/'
}

const install = `git clone https://github.com/sixzjd/smail.git
cd smail
npm install
npm ci --prefix server
npm ci --prefix web
npx wrangler login`

const provision = `npx wrangler d1 create smail
npx wrangler kv namespace create smail`

const release = `npm run db:init
npx wrangler secret put jwt_secret
npm run deploy:all`

const local = `npm run build
npm run db:init -- --local --config wrangler.local.toml
npx wrangler dev --config wrangler.local.toml`

function bindings(d1, kv) {
  return `[[routes]]
pattern = "mail.example.com"
zone_name = "example.com"
custom_domain = true

[[d1_databases]]
binding = "db"
database_name = "smail"
database_id = "${d1}"

[[kv_namespaces]]
binding = "kv"
id = "${kv}"

[vars]
domain = ["example.com"]
admin = "admin@example.com"`
}

export const guide = {
  zh: {
    lang: 'zh-CN', switchLabel: 'English', docs: '使用指南', heading: 'smail 使用与部署指南',
    intro: '在浏览器里收发邮件，连接常用的邮件客户端，或在自己的域名上搭建邮箱。',
    journeys: [
      { id: 'mailbox', title: '使用邮箱', text: '收发邮件、下载附件与恢复误删的邮件' },
      { id: 'clients', title: '连接邮件客户端', text: '在手机或电脑上配置 IMAP 与 SMTP' },
      { id: 'deploy', title: '自建部署', text: '配置 Cloudflare 资源并验证第一封邮件' }
    ],
    contents: '本页目录', top: '回到顶部', copy: '复制', copied: '已复制', copyFailed: '请选择并复制代码',
    mailboxTitle: '网页版邮箱', openInbox: '打开收件箱',
    mailbox: [
      ['收信与写信', '登录后选择要使用的邮箱地址。给重要邮件加星标。写信时可以排版、保存草稿和添加附件，发件地址和发送次数取决于管理员分配的角色。'],
      ['附件与正文图片', '打开邮件即可下载普通附件或查看内嵌图片，请使用有权阅读该邮件的账号登录。每封发信最多包含 10 个普通附件和 10 张内嵌图片，二者解码后的总大小上限为 20 MiB。服务商也可能设置更低的投递上限。'],
      ['恢复或彻底删除', '从收件箱或已发送删除的邮件会进入回收站，并保留附件。在回收站选中邮件即可恢复到原文件夹，也可彻底删除。其它邮件仍在引用的附件会保留。'],
      ['转发与通知', '管理员可在系统设置中按规则转发来信，或将新邮件通知推送至 Telegram。']
    ],
    clientsTitle: '连接邮件客户端', clientsIntro: '在已启用 bridge 的站点登录网页版，打开「客户端登录」获取本实例的服务器名和端口。在 Apple 邮件、Thunderbird 或 Outlook 中添加 IMAP 账号。',
    clientRows: [
      ['收件（IMAP）', '通常为 993，使用 SSL/TLS。'],
      ['发件（SMTP）', '通常为 465，使用 SSL/TLS，并启用身份验证。'],
      ['用户名与密码', '收发件均使用完整邮箱地址和 smail 网页登录密码。']
    ],
    clientHelp: '先同步收件箱，再发送测试邮件。若站点提供 STARTTLS，可按管理员给出的端口配置。自建站点需在可达的主机上运行 bridge，配置与主机名匹配的 TLS 证书，并将 Worker 的 imap_host、smtp_host 指向该主机。',
    clientLink: '查看本站客户端设置', bridgeLink: 'bridge 安装与排错',
    deployTitle: '自建部署', deployIntro: '准备 Git、Node.js 24 LTS、npm，以及使用 Cloudflare DNS 的域名。示例中 mail.example.com 是网页入口，example.com 是邮箱地址使用的域名。将它们替换为自己的域名。',
    steps: [
      { title: '下载代码并登录 Cloudflare', text: '进入仓库根目录后，在同一终端依次执行后续命令。登录时选择用于部署的 Cloudflare 账号。', code: install },
      { title: '创建 D1 与 KV', text: 'D1 存放邮件正文、用户和附件记录。KV 保存会话与缓存，也可存放附件。记下两条命令返回的资源 ID。如果使用 R2，请另外创建私有存储桶。', code: provision },
      { title: '填写当前实例的配置', text: '编辑根目录的 wrangler.toml。为 Worker 选择自己的 name，保留入口、assets 和定时任务。参照片段替换路由、绑定 ID 与管理员邮箱。管理员邮箱的域名须在 domain 中。启用 R2 时替换 r2 的 bucket_name，否则移除整个 r2_buckets 块。清除样例中的客户端主机名，按需保留 ai 绑定。', code: bindings('<D1_DATABASE_ID>', '<KV_NAMESPACE_ID>'), file: 'wrangler.toml' },
      { title: '初始化数据库并发布 Worker', text: 'db:init 使用已登录的 Wrangler 初始化配置中的远程 D1。首次运行会创建 admin 指定的账号，将初始密码写入操作者主目录下的私有文件 initial-password.txt，并在终端显示路径。已有账号保留原密码。为 jwt_secret 生成独立的高强度随机值，在 Wrangler 的交互提示中输入。新建 Worker 时，核对名称后确认。', code: release, link: [links.secrets, 'Wrangler 密钥说明'] },
      { title: '保护注册与登录', text: '未配置 Turnstile 时也有限流。每个 IP 在 10 分钟内最多提交 10 次注册，网页登录连续失败 10 次后需等待该时间段结束。邮件客户端按来源 IP 和邮箱地址单独计数。若开放注册，建议在 Cloudflare Turnstile 手动添加托管小部件，主机名填写网页邮箱域名。在系统设置的「Turnstile 人机验证」中保存 Site Key 和 Secret Key，开启注册验证与「登录失败 3 次后验证」。请勿公开 Secret Key。', link: [links.turnstile, '配置 Turnstile'] },
      { title: '接通外部来信', text: '打开 Cloudflare Email Routing，为邮箱域名启用路由并核对所需 MX 和 TXT 记录。将要接收的地址或 catch-all 规则的动作设为 Send to a Worker，选择刚部署的 smail Worker。若已有邮件服务，先规划现有地址的投递规则。', link: [links.routing, 'Cloudflare 邮件路由指南'] },
      { title: '按需启用外发并验证', text: '只收信或仅站内互发可跳过外发服务。使用 Resend 时，先验证发件域名的 DNS 记录，再到 smail 系统设置为同一域名添加具备发送权限的 API Key。已开通 Cloudflare 发件的实例也可配置 email 绑定，启用后优先使用该通道。', link: [links.resend, 'Resend 发件域名验证'] }
    ],
    verifyTitle: '检查收发是否成功', verify: [
      '在网页入口用 admin 指定的地址和初始密码登录。首次登录后在个人设置更改密码，重新登录并确认可以打开系统设置。',
      '从外部邮箱向站内已有地址发信，在收件箱核对主题和附件。收不到时先检查收件开关、收件地址和 Email Routing 规则的目标 Worker。',
      '若配置了外发，从站内回复到外部邮箱，确认外部收件箱收到。投递失败时检查发件域名验证、服务凭据、角色权限和额度。'
    ],
    localTitle: '只在本机运行', localText: '安装上述依赖，在 wrangler.local.toml 设置本地域名和管理员邮箱，在根目录的 .dev.vars 中设置本地专用的 jwt_secret。执行下列命令后打开终端显示的本地地址。', local,
    pricing: '查看 R2 免费额度与计费规则', storageQuestion: '附件占空间吗？',
    storageTitle: '存储与用量', storage: [
      ['附件存在哪里？', '收件和已发送中的附件都会占用空间。R2 标准存储每月含 10 GB·月免费额度，按账号合计。系统设置的「存储类型」显示当前后端。完整配置 S3 兼容存储时优先用 S3，其次是绑定的 R2，最后回退到 KV。邮件附件通过已登录的邮件页面读取，登录背景图可公开显示。请关闭存储桶和对象域名的公共读取权限。更换后端前需要迁移现有对象，才能继续读取历史邮件中的附件。'],
      ['附件会自动过期吗？', 'smail 默认不按时间删除附件。移到回收站后，附件仍占用空间。彻底删除最后一封引用该文件的邮件时，系统会尝试删除文件。建议定期检查回收站，确认不再需要后再彻底删除。直接按文件年龄清理存储桶，可能导致保留的邮件无法下载附件。'],
      ['下载失败怎么办？', '重新登录后从邮件详情重试。若旧邮件仍无法下载，请管理员核对当前存储绑定、文件是否已迁移及原始对象是否仍存在。'],
      ['用量和额度在哪里看？', 'smail 分析页展示收发件数、用户与邮箱数和趋势。要查看已用字节与读写次数，请在 Cloudflare 控制台分别打开该实例的 D1、KV 和 R2 资源。使用外部 S3 时请查看对应服务商的用量。发信额度还受角色和发信服务套餐限制。']
    ],
    supportTitle: '支持 smail', supportText: '如果 smail 对你有帮助，可以通过以下方式支持项目维护。', wechat: '微信支付', alipay: '支付宝'
  },
  en: {
    lang: 'en', switchLabel: '中文', docs: 'Guide', heading: 'smail mailbox guide',
    intro: 'Read mail in your browser, connect the mail app you already use, or run smail on your own domain.',
    journeys: [
      { id: 'mailbox', title: 'Use webmail', text: 'Read, write and recover messages and download files' },
      { id: 'clients', title: 'Connect a mail client', text: 'Set up IMAP and SMTP on your phone or computer' },
      { id: 'deploy', title: 'Self-host smail', text: 'Set up Cloudflare and verify your first delivery' }
    ],
    contents: 'On this page', top: 'Back to top', copy: 'Copy', copied: 'Copied', copyFailed: 'Select and copy the code',
    mailboxTitle: 'Webmail', openInbox: 'Open inbox',
    mailbox: [
      ['Read and compose', 'Sign in and select your mailbox. Star messages you want to find again. You can format drafts and attach files when composing. Your role determines which addresses you can use and how much mail you can send.'],
      ['Attachments and inline images', 'Open a message to download a file or view an inline image. Sign in with an account that can read that message. Each outgoing message accepts up to 10 ordinary attachments and 10 inline images, with a combined limit of 20 MiB after decoding. The sending provider may impose a lower delivery limit.'],
      ['Restore or permanently delete', 'Deleting mail from Inbox or Sent moves it to Trash with its attachments. Select a message in Trash to restore it to its original folder or permanently delete it. Files referenced by other messages are retained.'],
      ['Forwarding and notifications', 'Administrators can set rules in System Settings to forward incoming messages or send new mail notifications to Telegram.']
    ],
    clientsTitle: 'Connect a mail client', clientsIntro: 'Sign in to a site running the smail bridge. Open Client Login in webmail for the hostnames and ports for your site. Add an IMAP account in Apple Mail, Thunderbird or Outlook.',
    clientRows: [
      ['Incoming (IMAP)', 'Usually port 993 with SSL/TLS.'],
      ['Outgoing (SMTP)', 'Usually port 465 with SSL/TLS and authentication enabled.'],
      ['Credentials', 'Use your full mailbox address and smail web password for both servers.']
    ],
    clientHelp: 'Sync your inbox, then send a test message. Use STARTTLS only on ports advertised by your operator. For self-hosting, run the bridge on a reachable host with a matching TLS certificate. Set the Worker’s imap_host and smtp_host to your bridge hostname.',
    clientLink: 'View this site’s client settings', bridgeLink: 'Bridge setup and troubleshooting',
    deployTitle: 'Self-host smail', deployIntro: 'Install Git, Node.js 24 LTS and npm. Use a domain managed by Cloudflare DNS. In these examples mail.example.com serves webmail and example.com appears after the @ in email addresses. Substitute your own domains.',
    steps: [
      { title: 'Get the code and sign in to Cloudflare', text: 'Once you enter the repository root, run all remaining commands from that directory. Choose the Cloudflare account that will host the service.', code: install },
      { title: 'Create D1 and KV resources', text: 'D1 stores message bodies, users and attachment records. KV holds sessions and cached data and can store files. Keep both resource IDs from the output. If you plan to use R2, create a private bucket as well.', code: provision },
      { title: 'Configure your instance', text: 'Edit wrangler.toml in the repository root. Choose your own Worker name and keep the entry point, assets and cron settings. Adapt the routes, binding IDs and admin address in the excerpt below. The admin address must belong to a domain listed in domain. Set the r2 bucket_name to your bucket, or remove the r2_buckets block to use KV. Remove the sample client hostnames and keep the ai binding only if needed.', code: bindings('YOUR_D1_DATABASE_ID', 'YOUR_KV_NAMESPACE_ID'), file: 'wrangler.toml' },
      { title: 'Initialize D1 and deploy the Worker', text: 'db:init uses your authenticated Wrangler CLI to initialize the configured remote database. On a fresh installation it creates the admin account and prints the path to a private initial-password.txt file in your home directory. Existing accounts keep their passwords. Generate a strong random value for jwt_secret and enter it at the Wrangler prompt. If asked to create a Worker, confirm the name.', code: release, link: [links.secrets, 'Wrangler secrets guide'] },
      { title: 'Protect sign-ups and sign-ins', text: 'Limits apply even without Turnstile. Each IP gets 10 registration requests per 10 minutes. After 10 consecutive web sign-in failures, wait for the window to end. Mail clients have separate limits per IP and mailbox. If registration is open, add a Managed widget in Cloudflare Turnstile for your webmail hostname. Save the Site Key and Secret Key in System Settings under Turnstile, then enable registration checks and verification after 3 failed sign-ins. Keep the Secret Key private.', link: [links.turnstile, 'Set up Turnstile'] },
      { title: 'Route incoming mail to smail', text: 'Enable Email Routing for your mailbox domain in Cloudflare and review the required MX and TXT records. For a specific address or the catch-all rule, choose Send to a Worker and select your deployed smail Worker. If the domain already receives mail elsewhere, plan the routes for existing addresses first.', link: [links.routing, 'Cloudflare email routing guide'] },
      { title: 'Enable external sending if needed', text: 'Receiving mail and sending between local mailboxes can work without an outbound provider. To use Resend, verify DNS for the sending domain, then enter a sending API key for that domain in smail System Settings. If your account has Cloudflare outbound email enabled, you can configure the email binding. smail uses this binding first when present.', link: [links.resend, 'Verify a sending domain in Resend'] }
    ],
    verifyTitle: 'Check the complete delivery path', verify: [
      'Sign in at the webmail hostname with the configured admin address and its password. On first use, change the initial password in your profile. Sign in again and open System Settings.',
      'Send from an external mailbox to an existing smail address. Check the subject and attachment in Inbox. For missing mail, check the receiving switch, recipient address and the Worker selected by the routing rule.',
      'If you enabled outbound sending, reply to the external address and confirm arrival there. For failures, check sender-domain verification, provider credentials, role permissions and quotas.'
    ],
    localTitle: 'Run on your computer', localText: 'Install the dependencies above. Set your local domain and admin address in wrangler.local.toml and a local-only jwt_secret in .dev.vars at the repository root. Run these commands and open the local URL printed by Wrangler.', local,
    pricing: 'R2 free allowances and pricing', storageQuestion: 'Do attachments use storage?',
    storageTitle: 'Storage and usage', storage: [
      ['Where are files stored?', 'Incoming and sent attachments use storage. R2 Standard includes 10 GB-month per account each month. Storage Location in System Settings shows the active backend. A fully configured S3-compatible backend takes precedence, followed by a bound R2 bucket, then KV. Messages serve files through authenticated reads. Login backgrounds can be displayed publicly. Disable public access to the bucket and its object domain. Migrate existing objects before switching backends so older attachments remain available.'],
      ['Do attachments expire?', 'By default, smail keeps attachments while a message references them, including messages in Trash. When you permanently delete the last message that uses a file, smail tries to remove the file from storage. Review Trash periodically and permanently delete only messages you no longer need. Age-based deletion rules on the bucket can break downloads in messages you keep.'],
      ['Why did a download fail?', 'Sign in again and reopen the message. If an older file still fails, ask the operator to check the storage bindings, migration and original object.'],
      ['Where can I check quotas?', 'The smail analytics page counts messages, users and mailboxes and shows trends. For storage bytes and operations, open your D1, KV and R2 resources in the Cloudflare dashboard. For external S3, check the provider’s usage dashboard. Roles and outbound provider plans also limit how much mail you can send.']
    ],
    supportTitle: 'Support smail', supportText: 'If you use smail, you can help fund its maintenance through either payment service.', wechat: 'WeChat Pay', alipay: 'Alipay'
  }
}
