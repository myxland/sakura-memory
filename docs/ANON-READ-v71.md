# 匿名只读浏览验证

时间：2026-12-09  
边界：只读公开内容；不登录、不发帖、不回帖、不点赞、不私信。

## B站

适配器：`lib/channels/bili.js`  
命令：

```bash
node -e "import('./lib/channels/bili.js').then(async({createBiliAdapter})=>{const a=createBiliAdapter();console.log(JSON.stringify(await a.read({kind:'video',url:'https://www.bilibili.com/video/BV1GJ411x7h7',limit:3})).slice(0,500))})"
```

结果：

```
ok: true
bvid: BV1GJ411x7h7
title: 【官方 MV】Never Gonna Give You Up - Rick Astley
readOnly: true
```

评论区：

```bash
node -e "import('./lib/learn/bili.js').then(async({fetchBiliComments})=>{console.log(await fetchBiliComments('https://www.bilibili.com/video/BV1GJ411x7h7',{limit:3}))})"
```

结果：

```
ok: true
count: 3
```

结论：B站公开视频/评论可匿名只读。

搜索：`discoverBilibili({terms:['音乐']})` 返回 5 条；`猫` 当前返回 0 条，属搜索源结果波动，不是登录问题。

已接入频道面板：关键词搜索 → 点结果 → 只读视频。

## 贴吧

尝试：

```
https://tieba.baidu.com/p/1234567890
https://tieba.baidu.com/f?kw=...
https://tieba.baidu.com/mo/q/m?kw=...
```

结果：

```
403
```

当前网络下贴吧对匿名 HTML 直接拒绝。  
现有 `lib/channels/tieba-read` 走 app protobuf，需要 `BDUSS`。

结论：贴吧暂不能匿名读；发帖/回帖继续后置，等 BDUSS。

## 抖音

只有只读适配器与草稿；未做匿名真实抓取。

## 不做

- 不绕验证码
- 不伪造 Cookie
- 不自动发帖/回帖/点赞
- 不把公开内容当用户事实
