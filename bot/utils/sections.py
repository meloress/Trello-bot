"""Bitta botga birlashtirilgan bo'limlar (2026-12-11, rahbar: "ishchilar 3 ta alohida botdan
ro'yxatdan o'tib yurmasin, hamma xabar bitta botdan kelsin").

Vazifa bot (`bot/vazifa/`) va Checklist bot (`bot/checklist/`) kodi shu botning ichida. Flag
yoqilganda bo'lim shu bot orqali ishlaydi: chat handlerlari, jadvaldagi ishlar (savollar,
eslatmalar, jarimalar), Mini App (`/vazifa/`, `/checklist/`) va web panelning `/api/internal/*`.

O'chiq bo'lsa — bo'limning hech narsasi ishga tushmaydi (eski alohida bot ishlayveradi).
IKKALA bot bir vaqtda ishlasa, savollar ikki marta boradi: yoqishdan OLDIN eski botni
"yo'naltirish" rejimiga o'tkazing (CLAUDE.md, "Bitta bot" bo'limi). Web panel manzili
`web/src/routes/manage.js` dagi `MERGED` bilan bir commit'da o'zgaradi.
"""

CHECKLIST_ENABLED = False
VAZIFA_ENABLED = False
