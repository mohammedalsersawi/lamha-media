# محتوى لمحة · Lamha media

الفيديوهات والحسابات التجريبية لتطبيق **لمحة**. التطبيق يقرأ `catalog.json` ويشغّل الفيديوهات مباشرة من هنا.

كل الحسابات خيالية ومكتوب في نبذتها "حساب تجريبي". مصدر كل فيديو ورخصته في [CREDITS.md](CREDITS.md).

## تكملة الفيديوهات (50)

```bash
node tools/download.mjs     # ينزّل الناقص فقط، ويكمل من حيث توقف
node tools/build.mjs        # يضغط الفيديوهات ويكتب catalog.json و CREDITS.md
```

- يحتاج Node.js و ffmpeg.
- للبناء بما هو موجود فقط: `node tools/build.mjs --partial`
- إذا طبع البناء `CHECK BY HAND` فشاهد بداية الفيديو المذكور قبل النشر: قد تكون فيه بطاقة تعريف عليها بيانات أشخاص. الحل إضافة `skipCard: true` له في `tools/content.mjs` ثم حذف نسخته من `videos/` و `thumbnails/` وإعادة البناء.

## التجربة قبل النشر

```bash
node tools/serve.mjs        # يطبع عنوان الجهاز على الشبكة
```

ضع العنوان في ملف `.env.local` داخل مشروع التطبيق، ثم أعد تشغيل Expo:

```
EXPO_PUBLIC_CONTENT_URL=http://192.168.1.x:8090
```

احذف `.env.local` بعد النشر ليستخدم التطبيق الرابط المنشور.

## المجلدات

| المجلد | المحتوى |
|---|---|
| `tools/content.mjs` | الحسابات والنصوص، وهو الملف الذي تعدّله |
| `tools/sources.json` | رابط كل فيديو وصاحبه ورخصته |
| `originals/` | الملفات الأصلية (لا تُرفع إلى GitHub) |
| `videos/` ، `thumbnails/` ، `catalog.json` | ما يقرأه التطبيق |
