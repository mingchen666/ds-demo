import type { HelpImageId } from './helpImages.js'

export type HelpArticleId = 'start' | 'export' | 'import' | 'api-key' | 'first-chat' | 'faq'

export type HelpLink = { label: string; href: string }

export type HelpStep = {
  title: string
  body: string
  note?: string
  warning?: string
  links?: HelpLink[]
  action?: { label: string; target: 'data-settings' | 'provider-settings' | 'new-chat' }
  image?: { id: HelpImageId; label: string; device?: 'mobile' | 'desktop' }
}

export type HelpArticleBase = {
  navLabel: string
  category: string
  title: string
  lead: string
  time: string
  requires?: string
}

export type HelpJourneyItem = {
  step: string
  title: string
  body: string
  time: string
  cta: string
  target: HelpArticleId
}

export type HelpCopy = {
  chrome: {
    title: string
    subtitle: string
    close: string
    previous: string
    next: string
    screenshot: string
    screenshotHint: string
    tip: string
    warning: string
    versionNote: string
    independentNote: string
    timeLabel: string
    requireLabel: string
    navGroups: { label: string; ids: HelpArticleId[] }[]
  }
  start: HelpArticleBase & {
    plainTitle: string
    plainText: string
    heroTitle: string
    heroBody: string
    primaryCta: string
    secondaryCta: string
    journeyTitle: string
    journey: HelpJourneyItem[]
    altTitle: string
    altBody: string
    altCta: string
    prepareTitle: string
    prepare: string[]
    privacyTitle: string
    privacy: string[]
    note: string
  }
  export: HelpArticleBase & {
    steps: HelpStep[]
    afterTitle: string
    after: string[]
    warning: string
  }
  import: HelpArticleBase & {
    steps: HelpStep[]
    afterTitle: string
    after: string[]
    warning: string
  }
  'api-key': HelpArticleBase & {
    steps: HelpStep[]
    afterTitle: string
    after: string[]
    warning: string
  }
  'first-chat': HelpArticleBase & {
    steps: HelpStep[]
    afterTitle: string
    after: string[]
  }
  faq: HelpArticleBase & {
    items: { q: string; a: string }[]
    footerNote: string
  }
}

const zh: HelpCopy = {
  chrome: {
    title: '使用指南',
    subtitle: '从迁移到开聊，一步一步来',
    close: '关闭',
    previous: '上一篇',
    next: '下一篇',
    screenshot: '截图占位',
    screenshotHint: '截图正在补充中，先按文字步骤操作即可',
    tip: '小提示',
    warning: '注意',
    versionNote: '教程按当前版本整理。若官方页面改版，以实际界面为准。',
    independentNote: '本站是独立第三方客户端，与 DeepSeek 官方无隶属关系。',
    timeLabel: '预计：',
    requireLabel: '需要：',
    navGroups: [
      { label: '新手入门', ids: ['start'] },
      { label: '迁移对话', ids: ['export', 'import'] },
      { label: '模型与使用', ids: ['api-key', 'first-chat'] },
      { label: '疑难解答', ids: ['faq'] },
    ],
  },
  start: {
    navLabel: '3 分钟上手',
    category: '新手引导',
    title: '第一次用？照着这三步走',
    lead: '你不需要懂技术，也不用写代码。要迁移旧对话，就按「导出 → 导入」走；想直接开聊，只填一个 API Key 就行。',
    time: '约 3 分钟（不含导出等待）',
    requires: 'DeepSeek 网页版或 App 账号（迁移用）和开放平台账号（聊天用）',
    plainTitle: '先说明白几个词',
    plainText:
      '不懂 API 也没关系：API Key 就是一段以 sk- 开头的字符，复制粘贴即可；开放平台是另一个网站，专门用来创建 Key 和充值，和网页版/App 聊天分开计费；ZIP 是压缩包，下载后不用解压。',
    heroTitle: '先选一条路线',
    heroBody: '两条路线互不影响，也可以都做。旧对话随时都能迁移，不必一次做完。',
    primaryCta: '从导出旧对话开始',
    secondaryCta: '先配置 API Key',
    journeyTitle: '完整流程',
    journey: [
      {
        step: '01',
        title: '导出旧对话',
        body: '在 DeepSeek 网页版或 App 导出全部对话，拿到一个 ZIP 文件。',
        time: '约 2 分钟 + 等待',
        cta: '查看导出步骤',
        target: 'export',
      },
      {
        step: '02',
        title: '导入到本站',
        body: '在「设置 → 数据管理」导入 ZIP，旧对话就回来了。',
        time: '约 1 分钟',
        cta: '查看导入步骤',
        target: 'import',
      },
      {
        step: '03',
        title: '配置 API Key',
        body: '去 DeepSeek 开放平台创建 Key，粘贴到本站的 API Key 输入框。',
        time: '约 2 分钟',
        cta: '查看配置步骤',
        target: 'api-key',
      },
    ],
    altTitle: '只想先聊两句？',
    altBody: '先完成第 3 步配置 Key，就可以直接开新对话。旧对话可以以后随时迁移。',
    altCta: '直接去配置 Key',
    prepareTitle: '开始前准备好',
    prepare: [
      '一个浏览器：电脑或手机都可以（Chrome、Edge、Safari 或 Firefox）',
      'DeepSeek 网页版或 App 账号：用来导出历史对话',
      'DeepSeek 开放平台账号：另一个网站，用来创建 API Key，需单独充值',
      '不用懂编程：API Key 只是一串字符，复制粘贴即可',
      '如果本地已有重要对话，先导出备份再导入',
    ],
    privacyTitle: '数据放在哪里？',
    privacy: [
      '对话、附件和 API Key 都保存在当前浏览器的本地存储里，不会经过本站服务器。',
      '换电脑、换浏览器或清理站点数据都会丢失，请定期在「设置 → 数据管理」导出备份。',
      'API Key 只会发送给你配置的模型服务商。',
    ],
    note: '注意：网页版/App 能聊天，不代表这里能直接用。本站走开放平台余额，是另一套计费，需要单独充值。',
  },
  export: {
    navLabel: '导出旧对话',
    category: '数据迁移 · 第 1 步',
    title: '从 DeepSeek 导出全部对话',
    lead: 'DeepSeek 网页版和 App 都可以把历史对话打包成一个 ZIP 压缩包，里面包含会话列表、消息和图片。本站可以直接读取这个 ZIP，不需要解压。',
    time: '约 2 分钟，导出等待时间另算',
    requires: 'DeepSeek 网页版或 App 账号；建议在电脑上完成导入',
    steps: [
      {
        title: '打开 DeepSeek 网页版或 App',
        body: '网页版就在浏览器打开 chat.deepseek.com；手机 App 直接打开 DeepSeek。两边都能导出，文件较大时用电脑下载更稳。',
        links: [{ label: '打开 chat.deepseek.com', href: 'https://chat.deepseek.com/' }],
      },
      {
        title: '找到「数据管理」',
        body: '网页版点左下角头像或「设置」，进入「设置 → 数据管理」；App 点「我的 → 设置 → 数据管理」。不同版本名字可能略有差异，找「导出」或「数据管理」即可。',
        note: '如果找不到，可在设置里搜索「数据」，或查看官方帮助中心。',
      },
      {
        title: '发起导出并确认',
        body: '在「数据管理」里找到「导出所有历史对话」，点「导出数据」并按提示确认。文件由官方服务器打包，不会立刻开始下载。',
        warning: '历史对话很多时需要几分钟到几小时。可以先关掉页面，稍后回到「数据管理」查看进度。',
      },
      {
        title: '下载 ZIP 文件',
        body: '完成后，网页版会在「数据管理」里给出下载入口；App 一般在站内通知或「数据管理」里给出入口，部分账号也会收到邮件。下载得到的文件名为 deepseek_data-日期_时间.zip。',
        note: '下载链接通常有时效；过期了重新导出一次即可。',
        image: { id: 'export-download', label: '「导出所有历史对话」旁的下载按钮' },
      },
      {
        title: '保持 ZIP 原样',
        body: '不需要解压、改名或整理文件夹。下一步直接选择这个 ZIP 文件导入本站。',
      },
    ],
    afterTitle: '导出包里有什么？',
    after: [
      '全部会话的标题、置顶状态和消息（包括你重新生成过的多个回答版本）。',
      '消息正文、思考过程、搜索和网页阅读记录。',
      '官方导出中包含的图片原件。',
      '不含 API Key、账号密码和本站设置。',
    ],
    warning: '官方导出格式可能随版本变化。如果导入时提示版本不支持，请先更新本站，或重新导出一次。',
  },
  import: {
    navLabel: '导入到本站',
    category: '数据迁移 · 第 2 步',
    title: '把 ZIP 导入本站，旧对话就回来了',
    lead: '整个过程都在浏览器本地完成。导入会替换当前浏览器里的全部对话和附件，所以已有内容要先备份。',
    time: '约 1 分钟',
    requires: '上一步导出的 deepseek_data-日期_时间.zip',
    steps: [
      {
        title: '打开「设置 → 数据管理」',
        body: '电脑端点左下角「设置」；手机端点左上角菜单，再点「设置」。进入「数据管理」。',
        action: { label: '打开数据管理', target: 'data-settings' },
        image: { id: 'import-settings', label: '本站设置 → 数据管理 截图' },
      },
      {
        title: '选择 ZIP 文件',
        body: '点击「导入历史对话」右侧的「上传」，在系统文件选择器里选中官方导出的 ZIP。不要解压，也不要选择解压后的文件夹。',
      },
      {
        title: '确认覆盖',
        body: '会弹出「确认导入历史对话？」的确认框，正文提示导入会覆盖当前所有对话和附件，底部是「取消」和「确认导入」两个按钮。确认前，如果需要保留现有对话，先点「导出所有历史对话」备份。',
        warning: '导入是替换，不是合并。导入成功后，原来的本地对话和附件会被移除。',
      },
      {
        title: '等待导入完成',
        body: '确认后，弹窗里会显示导入进度和已处理的会话数。会话多时需要一点时间，期间不要关闭、刷新或切换页面。',
      },
      {
        title: '检查导入结果',
        body: '完成后页面会提示成功和导入的会话数量。回到左侧列表，先检查标题、置顶、分支和图片，再打开一条旧对话继续聊。',
      },
    ],
    afterTitle: '导入后请检查',
    after: [
      '左侧列表中的会话数量和标题是否正确。',
      '消息里的重新生成分支是否还能切换。',
      '带图片的对话是否能正常显示图片。',
      '打开一条旧对话，发一条新消息试试。',
    ],
    warning:
      '导入不会恢复 API Key、应用设置和记忆。Key 需要重新填写；记忆可以在「设置 → 记忆」里单独导入。',
  },
  'api-key': {
    navLabel: '配置 API Key',
    category: '模型与使用',
    title: '获取并填写 DeepSeek API Key',
    lead: 'API Key 就像一把只属于你的钥匙，不是账号密码。本站用它调用 DeepSeek 的模型，按实际用量扣费，Key 只保存在你的浏览器里。不懂技术也没关系，照着复制粘贴即可。',
    time: '约 2 分钟',
    requires: 'DeepSeek 开放平台账号；少量余额',
    steps: [
      {
        title: '打开 DeepSeek 开放平台',
        body: '用浏览器打开 platform.deepseek.com，登录或注册。这是另一个网站，用来创建 Key 和充值；它和网页版/App 聊天不是同一套计费，需要单独充值。',
        links: [{ label: '打开 DeepSeek 开放平台', href: 'https://platform.deepseek.com/' }],
      },
      {
        title: '确认余额',
        body: '打开「用量信息」，看「充值余额」。新账号通常是 0，点「去充值」先充一点，到账后再创建 Key；不用一次充很多，先试用即可。找不到充值入口时，点左上角菜单，在侧边栏选「充值」。',
        note: '网页版/App 的会员或免费额度，不能当这里的余额用。',
        links: [{ label: '前往充值', href: 'https://platform.deepseek.com/top_up' }],
        image: { id: 'key-balance', label: '用量信息与充值余额页面' },
      },
      {
        title: '进入 API Keys',
        body: '登录后点左上角菜单，在侧边栏选择「API keys」；也可以直接打开下面的链接。',
        links: [{ label: '打开 API Keys 页面', href: 'https://platform.deepseek.com/api_keys' }],
        image: { id: 'key-platform', label: '开放平台菜单里的 API keys 入口' },
      },
      {
        title: '创建 API Key',
        body: '点击「创建 API Key」，名称随便填，例如 chat-demo。以后在列表里就按这个名字辨认。',
        image: { id: 'key-create', label: '创建 API Key 弹窗，名称随便填' },
      },
      {
        title: '复制 Key',
        body: '创建后立即点复制，拿到完整的 Key（通常以 sk- 开头）。关闭弹窗后就看不到完整内容了；没复制到就删掉重新创建一个。',
        warning: '不要把 Key 发到群里、截图或提交到代码仓库。泄露后请立刻在开放平台删除并重建。',
      },
      {
        title: '粘贴到本站',
        body: '回到本站，点左下角「设置」（手机点左上角菜单 →「设置」），进入「模型服务商 → DeepSeek」，把 Key 粘贴到「API Key」输入框。下面的「API 地址」保持默认，不用改；点一下页面空白处就会自动保存。',
        note: '输入框里会显示成圆点，不会明文展示；粘贴时多带的空格会自动忽略。',
        action: { label: '打开模型服务商设置', target: 'provider-settings' },
        image: { id: 'key-paste', label: '本站模型服务商设置页截图' },
      },
      {
        title: '发一条消息测试',
        body: '关闭设置，点「开启新对话」，输入「你好」并发送。第一次回复可能要等几秒；能正常回复就说明 Key 和余额都没问题。',
        note: '如果报错，回到「设置 → 模型服务商」点「测试模型」，能看到具体原因。',
      },
    ],
    afterTitle: '如果失败',
    after: [
      '提示 Key 无效：确认复制完整、没有多余字符，且 Key 未被删除。',
      '提示余额不足：去开放平台充值；会员或免费额度不等于 API 余额。',
      '提示网络异常：检查网络，或确认浏览器允许访问 api.deepseek.com。',
      '仍然不行：在「模型服务商」里点「测试模型」，查看具体错误。',
    ],
    warning:
      'Key 只存在当前浏览器的本地存储里，不会上传到本站服务器。使用公用电脑后，请清理浏览器数据。',
  },
  'first-chat': {
    navLabel: '开始第一次对话',
    category: '模型与使用',
    title: '第一次对话，从这几件事开始',
    lead: '配置好 Key 后，聊天方式和网页版/App 差不多。下面这些入口最常用。',
    time: '约 1 分钟',
    requires: '已配置可用的 API Key',
    steps: [
      {
        title: '新建对话并输入',
        body: '点「开启新对话」（手机在左上角菜单里），在底部的输入框输入内容。Enter 发送，Shift + Enter 换行；发送按钮在输入框右侧。',
        action: { label: '开始新对话', target: 'new-chat' },
      },
      {
        title: '切换模型',
        body: '输入框上方有一个模型名称，点它可以切换模型。不确定选哪个就保持默认，默认的 DeepSeek 模型就够用。',
        note: '模型列表来自「设置 → 模型服务商」，没有启用的服务商不会出现在这里。',
      },
      {
        title: '按需打开思考与联网搜索',
        body: '输入框下方、发送按钮左侧有两个开关：「深度思考」和「联网搜索」，点一下即可开启或关闭。搜索会按当前设置的服务商执行，回答里会给出参考来源。',
      },
      {
        title: '添加图片或文件',
        body: '点击回形针添加图片或文件。图片可以直接识别，文档会交给 DeepSeek 处理。附件只保存在本地浏览器。',
        note: '不同模型支持的能力不同，发送前留意附件按钮是否可用。',
      },
      {
        title: '管理旧对话',
        body: '左侧列表支持搜索、重命名、置顶、分组和批量删除。重要对话建议定期在「设置 → 数据管理」导出备份。',
      },
    ],
    afterTitle: '几条使用建议',
    after: [
      '回复下方可以复制、重新生成、继续生成；重新生成会保留旧版本，可在消息版本里切换。',
      '对话很长时，早期内容会自动压缩成摘要，但原始消息不会删除。',
      '输入框支持语音输入；回复支持朗读，音色在「设置 → 通用设置」里切换。',
      '所有对话只在本机；换设备前先导出 ZIP。',
    ],
  },
  faq: {
    navLabel: '常见问题',
    category: '疑难解答',
    title: '常见问题',
    lead: '迁移和配置中最容易遇到的几个问题，先看这里。',
    time: '2 分钟',
    items: [
      {
        q: '我完全不懂 API，也能用吗？',
        a: '能。你不需要写代码，也不用懂接口。只要去 DeepSeek 开放平台创建一段以 sk- 开头的 Key，复制到本站的 API Key 输入框就行，其他设置保持默认。',
      },
      {
        q: '网页版/App 明明能聊天，为什么这里还要充值？',
        a: '网页版/App 的会员或免费额度只用于官方聊天界面；本站是通过 API 调用模型，扣的是开放平台账户余额。两边分开计费，能聊天不代表 API 有余额。',
      },
      {
        q: '用这个大概要花多少钱？',
        a: '按实际用量扣费，普通聊天通常花得很少，具体以开放平台账单为准。先充少量试用即可，余额和每次用量都能在「用量信息」里看到。',
      },
      {
        q: '输入框提示「请先配置当前服务商的 API Key 和 API 地址」怎么办？',
        a: '只需要填 API Key；API 地址保持默认，不用改。粘贴 Key 后点一下页面空白处保存，再发消息试试。',
      },
      {
        q: '导入会合并对话，还是覆盖？',
        a: '会覆盖。导入成功后，当前浏览器里的全部对话和附件会被替换。如果本地已有重要对话，请先在「设置 → 数据管理」导出备份，再执行导入。',
      },
      {
        q: '官网或 App 导出的 ZIP 导入失败怎么办？',
        a: '先确认选择的是未解压的 ZIP，并且是最近从 DeepSeek 网页版或 App 重新导出的文件。旧版或损坏的文件可能无法导入；页面会显示具体原因，必要时重新导出一次。',
      },
      {
        q: '填了 API Key，为什么还是提示无效或余额不足？',
        a: '先确认 Key 复制完整、没有空格或被删除；再检查开放平台账户余额。DeepSeek 网页版/App 的聊天权益和开放平台的 API 余额是分开的，能聊天不代表 API Key 有余额。',
      },
      {
        q: 'API Key 存在哪里？安全吗？',
        a: 'Key 保存在当前浏览器的本地存储里，请求时直接发送给你配置的模型服务商，不经过本站服务器。但它仍属于本地存储：不要在公用电脑上保存，也不要分享 Key 或截图。',
      },
      {
        q: '换电脑或换浏览器后，对话还在吗？',
        a: '不在。对话、附件和 Key 都跟当前浏览器绑定。换设备前，在「设置 → 数据管理」导出 ZIP，然后在新设备上导入；Key 需要重新填写。',
      },
      {
        q: '导入后图片或附件显示不全？',
        a: '官方导出通常包含图片原件，但非图片附件可能只有文件名和大小，没有文件内容。缺失原件的附件会保留文件名等信息，但无法再次发送给模型。',
      },
      {
        q: '这个站是 DeepSeek 官方吗？',
        a: '不是。本站是独立第三方客户端，不提供账号体系，也不托管你的对话。它使用你提供的 API Key 直接调用 DeepSeek 接口。',
      },
      {
        q: '导入时能只导入部分对话吗？',
        a: '当前版本暂不支持选择部分会话，导入会处理整个 ZIP。导入完成后，可以在左侧列表里删除不需要的对话。',
      },
    ],
    footerNote: '如果仍然解决不了，请记录页面上的完整错误提示，并保存相关截图，方便进一步排查。',
  },
}

const en: HelpCopy = {
  chrome: {
    title: 'Guide',
    subtitle: 'From migration to your first chat',
    close: 'Close',
    previous: 'Previous',
    next: 'Next',
    screenshot: 'Screenshot placeholder',
    screenshotHint: 'Screenshot coming soon. Follow the written steps for now.',
    tip: 'Tip',
    warning: 'Heads-up',
    versionNote:
      'Written for the current version. If the official site changes, follow what you see there.',
    independentNote: 'This is an independent third-party client, not affiliated with DeepSeek.',
    timeLabel: 'Time:',
    requireLabel: 'You need:',
    navGroups: [
      { label: 'Getting started', ids: ['start'] },
      { label: 'Migrate chats', ids: ['export', 'import'] },
      { label: 'Models & usage', ids: ['api-key', 'first-chat'] },
      { label: 'Troubleshooting', ids: ['faq'] },
    ],
  },
  start: {
    navLabel: '3-minute setup',
    category: 'Getting started',
    title: 'First time here? Follow these three steps',
    lead: 'No technical background or coding needed. Moving old chats takes an export and an import; to start fresh, you only need to paste an API key.',
    time: 'About 3 minutes, excluding export processing time',
    requires:
      'A DeepSeek web or app account (for migration) and a DeepSeek Platform account (for chatting)',
    plainTitle: 'A few words, explained',
    plainText:
      'No API knowledge needed: an API key is just a string starting with sk- that you copy and paste. The Platform is a separate site for creating keys and topping up, billed separately from web/app chat. A ZIP is a compressed file — no need to unzip it.',
    heroTitle: 'Pick a route',
    heroBody:
      'The two routes are independent, and you can do both. Old chats can be migrated at any time.',
    primaryCta: 'Start with exporting old chats',
    secondaryCta: 'Configure an API key first',
    journeyTitle: 'The full flow',
    journey: [
      {
        step: '01',
        title: 'Export from DeepSeek',
        body: 'Export all conversations from the DeepSeek website or app and get a ZIP file.',
        time: 'About 2 minutes + wait',
        cta: 'View export steps',
        target: 'export',
      },
      {
        step: '02',
        title: 'Import here',
        body: 'Import the ZIP in Settings → Data and your chats come back.',
        time: 'About 1 minute',
        cta: 'View import steps',
        target: 'import',
      },
      {
        step: '03',
        title: 'Configure an API key',
        body: 'Create a key on the DeepSeek Platform and paste it into the API Key field in this app.',
        time: 'About 2 minutes',
        cta: 'View API key steps',
        target: 'api-key',
      },
    ],
    altTitle: 'Just want to chat first?',
    altBody:
      'Complete step 3 to configure a key, then start a new chat. You can migrate old conversations later.',
    altCta: 'Go to API key setup',
    prepareTitle: 'Before you start',
    prepare: [
      'A browser on a computer or phone (Chrome, Edge, Safari, or Firefox)',
      'A DeepSeek web or app account: used to export your history',
      'A DeepSeek Platform account: a separate site used to create an API key; API billing is separate',
      'No coding needed: an API key is just a string you copy and paste',
      'If you already have important chats locally, export a backup before importing',
    ],
    privacyTitle: 'Where is my data?',
    privacy: [
      'Chats, attachments, and API keys stay in this browser’s local storage. They do not pass through this site’s server.',
      'Switching devices or browsers, or clearing site data, will remove them. Export a backup regularly in Settings → Data.',
      'Your API key is only sent to the model provider you configure.',
    ],
    note: 'Note: being able to chat in the web app does not mean this app works yet. This app uses the Platform balance, which is billed separately and needs its own top-up.',
  },
  export: {
    navLabel: 'Export from DeepSeek',
    category: 'Migration · Step 1',
    title: 'Export all conversations from DeepSeek',
    lead: 'DeepSeek web and app can both package your history into a ZIP file containing the conversation list, messages, and images. This app can read that ZIP directly — no need to unzip it.',
    time: 'About 2 minutes, plus export processing time',
    requires: 'A DeepSeek web or app account; a desktop browser is recommended for importing',
    steps: [
      {
        title: 'Open the DeepSeek website or app',
        body: 'Visit chat.deepseek.com in a browser, or open the DeepSeek app. Both can export; a computer is easier when the file is large.',
        links: [{ label: 'Open chat.deepseek.com', href: 'https://chat.deepseek.com/' }],
      },
      {
        title: 'Find “Data management”',
        body: 'On the website, open the avatar or Settings in the lower-left; in the app, go to Me → Settings → Data management. Labels vary slightly by version; look for “Export” or “Data management”.',
        note: 'If you cannot find it, search “data” in Settings or check DeepSeek’s official help center.',
      },
      {
        title: 'Request the export',
        body: 'Under Data management, find “Export all chats”, click “Export data”, and confirm the prompt. DeepSeek packages the file on its servers, so the download does not start immediately.',
        warning:
          'With a large history, this can take minutes to hours. You can close the page and come back later.',
      },
      {
        title: 'Download the ZIP',
        body: 'When it is ready, the website shows a download link in Data management; the app usually shows the entry in its notifications or Data management, and some accounts also get an email. The file is named deepseek_data-date_time.zip.',
        note: 'Download links usually expire. If yours expired, export again.',
        image: { id: 'export-download', label: 'Download button next to “Export all chats”' },
      },
      {
        title: 'Keep the ZIP as-is',
        body: 'Do not unzip or rename it. In the next step, import this deepseek_data-date_time.zip directly.',
      },
    ],
    afterTitle: 'What is inside the export?',
    after: [
      'Titles, pinned state, and messages for every conversation, including every regenerated answer version.',
      'Message text, thinking, search, and web-reading records.',
      'Image originals included by DeepSeek’s export.',
      'No API keys, account passwords, or app settings.',
    ],
    warning:
      'The official export format may change. If the import reports an unsupported version, update the app or export again.',
  },
  import: {
    navLabel: 'Import here',
    category: 'Migration · Step 2',
    title: 'Import the ZIP and get your chats back',
    lead: 'Everything happens locally in your browser. Importing replaces all conversations and attachments in this browser, so back up anything important first.',
    time: 'About 1 minute',
    requires: 'The deepseek_data-date_time.zip from the previous step',
    steps: [
      {
        title: 'Open Settings → Data',
        body: 'On a computer, click “Settings” in the lower-left; on a phone, open the menu in the upper-left and tap “Settings”. Then open “Data”.',
        action: { label: 'Open Data settings', target: 'data-settings' },
        image: { id: 'import-settings', label: 'Settings → Data in this app' },
      },
      {
        title: 'Choose the ZIP',
        body: 'Click “Upload” next to “Import chat history” and select the official ZIP. Do not unzip it or select the extracted folder.',
      },
      {
        title: 'Confirm the replacement',
        body: 'A “Confirm import chat history?” dialog appears. It warns that importing overwrites all current conversations and attachments, with “Cancel” and “Confirm import” buttons. If you need to keep existing chats, click “Export all chats” first.',
        warning:
          'Importing replaces, not merges. After a successful import, the previous local conversations and attachments are removed.',
      },
      {
        title: 'Wait for the import',
        body: 'The dialog shows progress and how many conversations have been processed. Large histories take a little time; do not close, refresh, or navigate away.',
      },
      {
        title: 'Check the result',
        body: 'When it finishes, a success message reports how many conversations were imported. Check titles, pinned items, branches, and images in the sidebar, then open an old chat and continue it.',
      },
    ],
    afterTitle: 'After importing, check',
    after: [
      'The number of conversations and their titles in the sidebar.',
      'That regenerated branches can still be switched.',
      'That conversations with images display them correctly.',
      'That you can open an old chat and send a new message.',
    ],
    warning:
      'Importing does not restore API keys, app settings, or memory. Re-enter your key; memory can be imported separately in Settings → Memory.',
  },
  'api-key': {
    navLabel: 'Configure API key',
    category: 'Models & usage',
    title: 'Get and enter a DeepSeek API key',
    lead: 'An API key is like a private key, not your account password. This app uses it to call DeepSeek models; usage is billed by actual consumption, and the key stays in your browser. No technical knowledge needed — just copy and paste.',
    time: 'About 2 minutes',
    requires: 'A DeepSeek Platform account and a small balance',
    steps: [
      {
        title: 'Open the DeepSeek Platform',
        body: 'Open platform.deepseek.com in a browser and sign in or register. This is a separate site for creating keys and topping up; it is billed separately from DeepSeek web/app chat and needs its own balance.',
        links: [{ label: 'Open DeepSeek Platform', href: 'https://platform.deepseek.com/' }],
      },
      {
        title: 'Check your balance',
        body: 'Open “Usage” and check “Top-up balance”. New accounts usually start at zero — click “Top up” and add a small amount first, then create the key after it arrives. If you cannot find Top up, open the menu in the upper-left and choose “Top up” in the sidebar.',
        note: 'Web/app membership or free quota cannot be used as API balance here.',
        links: [{ label: 'Top up', href: 'https://platform.deepseek.com/top_up' }],
        image: { id: 'key-balance', label: 'Usage and top-up balance page' },
      },
      {
        title: 'Open API Keys',
        body: 'After signing in, open the menu in the upper-left and choose “API keys” in the sidebar, or use the link below.',
        links: [{ label: 'Open API Keys', href: 'https://platform.deepseek.com/api_keys' }],
        image: { id: 'key-platform', label: 'API keys entry in the Platform menu' },
      },
      {
        title: 'Create an API key',
        body: 'Click “Create API Key” and enter any recognizable name, such as chat-demo.',
        image: { id: 'key-create', label: 'Create API Key dialog' },
      },
      {
        title: 'Copy the key',
        body: 'Copy the full key right away (usually starting with sk-). After you close the dialog, the full value is no longer shown. If you did not copy it, delete the key and create a new one.',
        warning:
          'Never post the key in a group chat, screenshot it, or commit it to a repository. If it leaks, delete and recreate it immediately.',
      },
      {
        title: 'Paste it here',
        body: 'Back in this app, click “Settings” in the lower-left (on a phone: menu in the upper-left → Settings), open Providers → DeepSeek, and paste the key into “API Key”. Leave “API base URL” at its default — no need to change it. Click elsewhere on the page to save.',
        note: 'The field shows dots instead of the full key; extra spaces are ignored.',
        action: { label: 'Open Providers settings', target: 'provider-settings' },
        image: { id: 'key-paste', label: 'Providers settings in this app' },
      },
      {
        title: 'Send a test message',
        body: 'Close Settings, click “New chat”, and send “Hello”. The first reply may take a few seconds; a normal reply means both the key and the balance are fine.',
        note: 'If it errors, open Settings → Providers and click “Test model” to see the exact reason.',
      },
    ],
    afterTitle: 'If it fails',
    after: [
      'Invalid key: check that it was copied completely, has no extra characters, and has not been deleted.',
      'Insufficient balance: top up on the Platform. Membership or free quota is not API balance.',
      'Network error: check your connection and that the browser can reach api.deepseek.com.',
      'Still failing: use “Test model” in Providers settings to see the exact error.',
    ],
    warning:
      'The key is stored only in this browser’s local storage and is not uploaded to this site’s server. Clear browser data after using a shared computer.',
  },
  'first-chat': {
    navLabel: 'Start your first chat',
    category: 'Models & usage',
    title: 'Your first chat: the essentials',
    lead: 'Once your key works, chatting works much like the official website or app. These are the controls you will use most.',
    time: 'About 1 minute',
    requires: 'A working API key',
    steps: [
      {
        title: 'Start a chat and type',
        body: 'Click “New chat” (on a phone, it is in the upper-left menu), then type in the composer at the bottom. Enter sends; Shift + Enter inserts a new line. The send button is on the right of the composer.',
        action: { label: 'Start a new chat', target: 'new-chat' },
      },
      {
        title: 'Switch models',
        body: 'Click the model name above the composer to switch models. When unsure, keep the default — the default DeepSeek model is enough.',
        note: 'Models come from Settings → Providers. Providers that are not enabled do not appear here.',
      },
      {
        title: 'Enable thinking or web search',
        body: 'Below the composer, to the left of the send button, are two toggles: Deep thinking and Web search. Click one to turn it on or off. Search follows the provider configured in Settings and cites sources in replies.',
      },
      {
        title: 'Add images or files',
        body: 'Click the paperclip to attach images or files. Images can be understood directly; documents are handled by DeepSeek. Attachments are stored only in your browser.',
        note: 'Capabilities differ by model. Check whether the attachment button is available before sending.',
      },
      {
        title: 'Manage old chats',
        body: 'The sidebar supports search, rename, pin, groups, and bulk delete. Export a backup regularly in Settings → Data.',
      },
    ],
    afterTitle: 'A few useful habits',
    after: [
      'Use copy, regenerate, and continue below a reply. Regenerating keeps old versions that you can switch between.',
      'Long conversations are condensed into a summary for context, but original messages are never deleted.',
      'The composer supports voice input and replies can be read aloud. Change the voice in Settings → General.',
      'All chats are local. Export a ZIP before switching devices.',
    ],
  },
  faq: {
    navLabel: 'FAQ',
    category: 'Troubleshooting',
    title: 'Frequently asked questions',
    lead: 'The most common issues with migration and API keys.',
    time: '2 minutes',
    items: [
      {
        q: 'I know nothing about APIs. Can I still use this?',
        a: 'Yes. You do not need to write code or understand APIs. Just create a key starting with sk- on the DeepSeek Platform, paste it into the API Key field, and leave the other settings at their defaults.',
      },
      {
        q: 'DeepSeek web/app already works — why do I need to top up here?',
        a: 'Web/app membership or free quota only applies to the official chat interface. This app calls the model through the API, which uses your Platform balance. They are billed separately: chat access does not mean the API has credit.',
      },
      {
        q: 'How much does it cost to use this?',
        a: 'You pay for actual usage. Normal chatting usually costs very little; check the Platform billing page for exact amounts. Start with a small top-up — your balance and usage are shown under “Usage”.',
      },
      {
        q: 'The composer says “configure the API key and API base URL first”. What should I do?',
        a: 'You only need to fill in the API key. Leave the API base URL at its default. After pasting the key, click elsewhere on the page to save, then send a message.',
      },
      {
        q: 'Does importing merge or replace chats?',
        a: 'It replaces them. After a successful import, all conversations and attachments in this browser are replaced. Export a backup in Settings → Data before importing if you need to keep existing chats.',
      },
      {
        q: 'A ZIP exported from the website or app fails to import. What should I do?',
        a: 'Make sure you selected the unzipped ZIP and that it was exported recently from the DeepSeek website or app. Older or damaged files may fail; the page shows the exact reason — if needed, export again.',
      },
      {
        q: 'I entered an API key but it is invalid or has no balance.',
        a: 'Check that the key was copied completely, has no spaces, and has not been deleted. Then check the Platform balance. DeepSeek web/app chat access and Platform API balance are separate: chat access does not mean API credit.',
      },
      {
        q: 'Where is the API key stored? Is it safe?',
        a: 'The key is stored in this browser’s local storage and sent directly to the model provider you configure. It does not pass through this site’s server. It is still local storage: avoid it on shared computers and never share the key or a screenshot of it.',
      },
      {
        q: 'Will my chats follow me to another computer or browser?',
        a: 'No. Chats, attachments, and keys are tied to this browser. Export a ZIP in Settings → Data before switching, import it on the new device, and re-enter the key.',
      },
      {
        q: 'Some images or attachments are missing after import.',
        a: 'The official export usually includes image originals, but non-image attachments may only include name and size, not file content. Attachments without originals keep their name and size but cannot be sent to a model again.',
      },
      {
        q: 'Is this an official DeepSeek product?',
        a: 'No. This is an independent third-party client. It has no account system and does not host your conversations. It uses your API key to call DeepSeek directly.',
      },
      {
        q: 'Can I import only some conversations?',
        a: 'Not in the current version. Importing processes the whole ZIP. After importing, delete any conversations you do not need from the sidebar.',
      },
    ],
    footerNote:
      'If the problem persists, note the full error message and keep a screenshot so it can be investigated.',
  },
}

export const helpCopy: Record<'zh-CN' | 'en-US', HelpCopy> = {
  'zh-CN': zh,
  'en-US': en,
}
