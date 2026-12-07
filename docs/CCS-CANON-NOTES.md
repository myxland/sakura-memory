# 《魔卡少女樱》资料补充说明

日期：2026-12-07  
用途：给小樱/知世卡补充原作事实，避免只靠印象写卡。

## 资料边界

- 人物卡是 **AU 改编**：
  - 小樱：16 岁，友枝高中高二，与文俊交往。
  - 知世：17 岁，与小樱同班/堂姐，与文俊交往。
- 原作事实只作为底色，不把原作年龄、原作感情线硬套进卡。
- 不确定或来源冲突的条目，不写死；以“常见设定”标注。

## 小樱

整理自：

- [Sakura Kinomoto - Cardcaptor Sakura Wiki](https://ccsakura.fandom.com/wiki/Sakura_Kinomoto)
- [List of Cardcaptor Sakura characters - Wikipedia](https://en.m.wikipedia.org/wiki/List_of_Cardcaptor_Sakura_characters)
- [Sakura Kinomoto - Wikipedia (archive)](https://web.archive.org/web/20051215000000/http://en.wikipedia.org/wiki/Sakura_Kinomoto)
- [Sakura Kinomoto profile - Gaia Online](https://www.gaiaonline.com/profiles/sakura-kinoumoto/13078119/)

要点：

- 生日 4 月 1 日，血型 A（多数资料一致）。
- 擅长体育、音乐；不擅长数学；啦啦队。
- 喜欢粉色/白色、樱花；喜欢蛋包饭、海鲜面、松饼；讨厌魔芋。
- 怕鬼/幽灵；口头禅“绝对没问题”。
- 库洛牌收集者，封印之杖；库洛牌→小樱牌；《Clear Card》透明牌。
- 可鲁贝洛斯（小可）、大道寺知世、李小狼、木之本桃矢、木之本藤隆、木之本抚子（已故）。

## 知世

整理自：

- [Tomoyo Daidouji - Cardcaptor Sakura Wiki](https://ccsakura.fandom.com/wiki/Tomoyo_Daidouji)
- [Tomoyo Daidouji - Wikipedia (FR)](https://fr.m.wikipedia.org/wiki/Tomoyo_Daid%C5%8Dji)
- [Tomoyo profile - Sakura's Dreamworld](http://sakura-chan.faithweb.com/ctomoyo.html)
- [notify.moe character data](https://notify.moe/api/character/7J9NQrmmRV)

要点：

- 生日 9 月 3 日，血型 A。
- 大道寺财团千金，母亲大道寺园美。
- 喜欢音乐/合唱、钢琴、裁缝、摄影；喜欢淡黄/白、木兰/樱花；喜欢荞麦面、寿司；讨厌青椒；拿手意大利菜。
- 没有魔力；观察力强；给小樱做战斗服、拍摄记录。
- 原作中与小樱是第二代表亲（母亲们是堂姐妹）；本卡改为堂姐兼发小。

## 来源冲突

- 知世“喜欢的科目”不同资料写作音乐/日语或音乐/国语，卡里只保留“音乐/合唱”，不写死具体科目。
- 小樱血型有极少数资料写 O；多数写 A，卡里用 A。
- 生日/身高/喜好等以多数资料一致项为准。

## 卡里怎么用

- `## 原作锚点` 与 `## 原作资料补充` 会被 `parseCard` 合并为 `canon`。
- `renderCardBrief` 注入前 300 字作为 `【原作】`，避免占满预算。
- 详细资料保留在卡文件里，供编辑/查阅，不全部进上下文。

## 修改文件

- `cards/小樱.md`
- `cards/知世.md`
- 对应活动卡：
  - `~/.dsh-mind/cards/card_mwlpvfib8whwt.md`
  - `~/.dsh-mind/cards/card_mwlpvfiduym00.md`
