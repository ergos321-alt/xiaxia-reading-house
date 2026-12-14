# 插画书摘

阅读器、笔迹和画廊沿用 window.studio。新建默认打开插画预览。更换模板中可选插画、自己的图片或经典版式。保存成功后可下载当前 PNG，也可以查看画廊、收藏、放入相框。以前的作品仍使用原来的版式重编，切换到插画版式后会追加修订。打开经典编辑器时尚未保存的选项不会自动迁移。

## 服务契约

沿用 POST /api/study/preview 和 saveStudy(kind="excerpt")。提供 book_id、稳定 id、data.source（阅读器的 engine_locator 或 chapter_id、start_block_id、start_offset、end_block_id、end_offset）、data.style.print。编辑时带现有 version。插画键如下。

|键|名称|
|---|---|
|tide|星河夜车|
|mist|空山|
|garden|石榴花笺|
|orchard|在花园里|
|cape|风从海上来|
|home|灯下对读|
|iris|鸢尾手记|
|snow|雪野|
|hare|草间小志|
|original / mount|照片原幅 / 留白，另传 data.media，使用 uploadStudyMedia 或 listStudyMedia 的图片 ID|

灯下对读使用 data.style.notes=true 读取该书同章、同段、相同选区的批注与感想。开启防剧透的网页不请求附言。data.lines 是可选的展示分行，仅在匹配校验后的选文时有效。data.text 由服务器确定。旧版 style.edition 与新键互斥。预览返回 X-Proof，保存请求顶层可传 proof，若图片内容改变会返回 409 proof_changed。模板抽屉调用同一预览端点的 picker=art 或 picker=photos，缩略图不写入媒体库。

最终 PNG 宽 1440，单图最多 1800 万像素。过长会明确提示换版或分段。原图走私有媒体库，GET /api/study/media?photos=1 分页返回可重用照片，排除画廊输出。照片格式为 PNG、JPEG 或 WebP。原图与导出都仅对已授权身份可读。

## 资源与发布

不改数据库结构。交付素材只进现有 reading_private.art。prints.json 保存九幅 WebP 的 SHA-256。与 R2 使用相同的 r2/<摘要> 键，按 part 升序拼接并校验摘要。使用同一素材时不重复入库。没有素材库的环境可以使用测试替身验证排版和数据约束。不要上传私人素材到公开仓库。

回滚应用时重新部署前一版本 59701fa，保留 study_versions、study_media、私有图片和所有原文记录。旧版画廊可以展示已存的 PNG，回滚期间请勿用旧编辑器覆盖新版作品。前滚后按 edition_version=3 恢复新版编辑。没有破坏性数据库回滚步骤。
