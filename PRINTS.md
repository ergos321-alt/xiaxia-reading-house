# 书摘工作室

阅读器、笔迹与画廊都从 window.studio 打开。默认选中「生根的月亮」。更换模板后，底部抽屉保留，横向浏览插画、图片或五类经典版式。再次点选同一经典类别或「换版」可切换变体。高级设置提供纸色、自由排版及私人模板。

## 数据与隐私

浏览器通过 POST /api/study/print-context 取得经原文定位校验的文字、作者、可选同段感想、月亮版心数据和 proof。开启防剧透时不请求感想。正文与分行展示分别保存在 data.text 和 data.lines。插画、照片、十种经典版式和自由排版使用同一张 Canvas 预览和导出，宽 1080，长文自动延展。系统字体可能影响字形。过长选文会提示分段。

下载使用本地 JPEG，不创建记录。临时选图只使用本地对象 URL，退出后释放。主动收藏时向 /api/study 发送 multipart 的 payload 和 finished，服务端重验定位、元数据和版本，检查 JPEG 并清除元数据。仅保存成品时，重开可以下载原成品，重新排版需要重新选择临时原图。主动保存私人模板才写入可复用图片。历史版本、归档、恢复、共享文件保护及永久删除沿用原数据模型。已退役的模板按独立成品文件显示。

## 兼容接口

MCP saveStudy(kind="excerpt") 与 POST /api/study/preview 保留服务端 PNG 排版。提供 book_id、稳定 id、data.source（engine_locator 或 chapter_id、start_block_id、start_offset、end_block_id、end_offset）和 data.style.print。编辑时传现有 version。使用 data.style.edition 时省略 print。

|键|名称|
|---|---|
|moon|生根的月亮|
|mist|空山|
|garden|石榴花笺|
|orchard|在花园里|
|cape|风从海上来|
|home|灯下对读|
|iris|鸢尾手记|
|snow|雪野|
|hare|草间小志|
|original / mount|照片原幅或留白，另传 data.media|

moon 与 home 支持 data.style.notes=true。经典版式键见 static/editions/templates.json。服务端旧预览返回 X-Proof，保存时可传 proof 防止感想变化。浏览器的上下文摘要仅核对原文和感想，不能验证用户提交图像中的文字。

## 资源与发布

prints.json 记录九幅图版、moon-paper 和 rail 的 SHA-256。资源仅存于现有 reading_private.art，键为 r2/ 加摘要，按 part 升序拼接。月亮图版需保留整幅透明留白，纸纹沿纵向重复，图版只画一次。服务器根据 R2 参考程序计算文字坐标，Canvas 和旧接口共用。rail 是九个插画和五个经典入口的 144px 横向缩略图条，新增键未在条内时按需使用 thumb=1。不得提交私有图片、样张、测试选文或连接凭据。

无需数据库结构迁移。上线前运行 release_check.py，切换后确认新服务和插画、经典版式均正常，旧实例退出后方可回收已停用的旧图版。回滚到 1b6de6f 前必须保证对应版本 prints.json 的原图已在私有库中。禁止删除历史成品、原图素材及 study_versions 记录来回退代码。
