// node tests/test_access.js — loginlar: kim nimani ko'radi/qila oladi (src/access.js).
const assert = require('assert');
const {
  PAGES, ACTIONS, TEMPLATES, rightsOf, can, rightFor, canManage, employeeDenied, normLogin, hashPassword, verifyPassword,
} = require('../src/access');

(async () => {
  // Admin va rahbar — hamma narsa; boshqalar — faqat belgilangani
  for (const role of ['admin', 'supervisor']) {
    const r = rightsOf({ employee_role: role, pages: [], actions: [] });
    assert.strictEqual(r.full, true, role);
    assert(can(r, 'checklist') && can(r, 'users.manage'), role);
  }
  const w = rightsOf({ employee_role: 'worker', pages: ['orders'], actions: [] });
  assert.strictEqual(w.full, false);
  assert(can(w, 'orders')); assert(!can(w, 'tasks')); assert(!can(w, 'employee.add'));
  assert.strictEqual(can(rightsOf({ employee_role: null, pages: ['orders', 'bogus'], actions: ['root'] }), 'bogus'), false); // noma'lum id tashlanadi
  assert.deepStrictEqual(rightsOf({ employee_role: null, pages: null, actions: undefined }), { full: false, pages: [], actions: [] });
  assert.strictEqual(rightsOf({ id: 0, full: true }).full, true); // zaxira admin

  // Shablonlar faqat ma'lum id'lardan
  for (const t of Object.values(TEMPLATES)) {
    assert(t.pages.every((p) => PAGES.some((x) => x.id === p)));
    assert(t.actions.every((a) => ACTIONS.some((x) => x.id === a)));
  }
  assert.deepStrictEqual(TEMPLATES.viewer.actions, []);
  for (const [k, t] of Object.entries(TEMPLATES)) {
    assert(t.label && t.hint, k);
    assert(!t.actions.includes('users.manage'), k); // login ochish huquqi faqat qo'lda
    for (const a of t.actions) { // shablondagi har bir ish o'z sahifasi bilan keladi
      const { needs } = ACTIONS.find((x) => x.id === a);
      assert(!needs.length || needs.some((p) => t.pages.includes(p)), `${k}: ${a}`);
    }
  }
  assert.deepStrictEqual(Object.keys(TEMPLATES), ['viewer', 'accountant', 'self', 'head']);
  for (const x of [...PAGES, ...ACTIONS]) assert(x.hint, x.id);
  for (const a of ACTIONS) assert(a.needs.every((p) => PAGES.some((x) => x.id === p)), a.id);

  // Narxlar (2026-12-26): shablonda yo'q, faqat qo'lda; ko'rish o'zgartirishni bermaydi
  for (const t of Object.values(TEMPLATES)) assert(!t.pages.includes('prices') && !t.actions.includes('prices.manage'));
  for (const p of ['/api/prices', '/api/prices/history']) assert.deepStrictEqual(rightFor('GET', p), ['prices']);
  for (const [m, p] of [['POST', 'items'], ['POST', 'materials'], ['POST', 'links'], ['POST', 'items/3/restore'], ['PUT', 'items/3'],
    ['PUT', 'links'], ['PUT', 'materials'], ['DELETE', 'items/3'], ['DELETE', 'links'], ['DELETE', 'materials'], ['POST', 'sections'], ['PUT', 'sections'], ['DELETE', 'sections']]) {
    assert.deepStrictEqual(rightFor(m, `/api/prices/${p}`), ['prices.manage'], `${m} ${p}`);
  }
  assert.strictEqual(rightFor('DELETE', '/api/prices/history'), null);
  for (const p of ['links/3', 'links/3/restore']) assert.strictEqual(rightFor('POST', `/api/prices/${p}`), null);
  assert(!can(rightsOf({ pages: ['prices'], actions: [] }), 'prices.manage'));

  // Yo'l -> ruxsat
  assert.deepStrictEqual(rightFor('GET', '/api/a/overview'), ['overview']);
  assert.deepStrictEqual(rightFor('GET', '/api/a/employees/12'), ['employees']);
  assert.deepStrictEqual(rightFor('GET', '/api/a/vazifa/5'), ['tasks', 'employees']);
  assert.deepStrictEqual(rightFor('GET', '/api/a/checklist/5'), ['checklist', 'employees']);
  assert.deepStrictEqual(rightFor('GET', '/api/a/packing/5'), ['packing']);
  assert.deepStrictEqual(rightFor('GET', '/api/a/claims/order/2600'), ['claims']);
  assert.strictEqual(rightFor('GET', '/api/a/badges'), 'any');
  // Mening sahifam: id yo'q — server faqat loginning o'z xodimini beradi; boshqa /me/* yo'li ochilmaydi
  assert.strictEqual(rightFor('GET', '/api/a/me'), 'any');
  assert.strictEqual(rightFor('GET', '/api/a/me/vazifa/7'), 'any');
  assert.strictEqual(rightFor('GET', '/api/a/me/checklist'), 'any');
  assert.strictEqual(rightFor('GET', '/api/a/me/12'), null);
  assert.strictEqual(rightFor('GET', '/api/a/me/vazifa'), null);
  assert.strictEqual(rightFor('POST', '/api/a/me'), null);
  assert.deepStrictEqual([TEMPLATES.self.pages, TEMPLATES.self.actions], [[], []]);
  assert.deepStrictEqual(rightFor('POST', '/api/employees'), ['employee.add']);
  assert.deepStrictEqual(rightFor('GET', '/api/employees/departments'), ['employee.add', 'employee.edit']);
  assert.deepStrictEqual(rightFor('GET', '/api/employees/trello-members'), ['employee.add', 'employee.edit']);
  assert.deepStrictEqual(rightFor('GET', '/api/manage/employees/4'), ['employee.edit']);
  assert.deepStrictEqual(rightFor('POST', '/api/manage/employees/4/active'), ['employee.edit']);
  assert.deepStrictEqual(rightFor('POST', '/api/manage/vazifa/penalties/3/cancel'), ['penalty.cancel']);
  assert.deepStrictEqual(rightFor('POST', '/api/manage/checklist/days/3/cancel'), ['penalty.cancel']);
  // Qo'lda ball — faqat admin/rahbar: 'full' hech qaysi login ruxsatida bo'lmaydi
  assert.deepStrictEqual(rightFor('POST', '/api/manage/ball'), ['full']);
  assert.deepStrictEqual(rightFor('PUT', '/api/manage/ball/12'), ['full']);
  assert.strictEqual(rightFor('DELETE', '/api/manage/ball/12'), null);
  assert.deepStrictEqual(rightFor('GET', '/api/manage/packing/people'), ['packing.manage']);
  assert.deepStrictEqual(rightFor('POST', '/api/manage/packing/7/assignees'), ['packing.manage']);
  assert.deepStrictEqual(rightFor('POST', '/api/manage/packing/7/rating'), ['packing.manage']);
  assert.deepStrictEqual(rightFor('GET', '/api/a/packing/report'), ['packing']);
  assert.deepStrictEqual(rightFor('GET', '/api/packing/settings'), ['packing', 'settings.manage']);
  assert.deepStrictEqual(rightFor('POST', '/api/packing/settings/korpus'), ['settings.manage']);
  assert.deepStrictEqual(rightFor('POST', '/api/packing/packers/fasad'), ['packing.manage']);
  assert.strictEqual(rightFor('POST', '/api/packing/settings/mebel'), null);
  assert.strictEqual(rightFor('POST', '/api/packing/packers/x'), null);
  assert.strictEqual(rightFor('POST', '/api/manage/packing/x/assignees'), null);
  {
    const allRights = rightsOf({ employee_role: 'worker', pages: [...PAGES.map((p) => p.id), 'full'], actions: [...ACTIONS.map((a) => a.id), 'full'] });
    assert.strictEqual(can(allRights, 'full'), false); // hamma sahifa va amal berilgan login ham ball yoza olmaydi
    assert.strictEqual(can(rightsOf({ employee_role: 'supervisor' }), 'full'), true);
    assert.strictEqual(can(rightsOf({ id: 0, full: true }), 'full'), true);
  }
  assert.deepStrictEqual(rightFor('GET', '/api/users'), ['users.manage']);
  assert.deepStrictEqual(rightFor('POST', '/api/users/3/password'), ['users.manage']);
  assert.deepStrictEqual(rightFor('GET', '/api/audit'), ['users.manage']);
  assert.deepStrictEqual(rightFor('GET', '/api/users/3/history'), ['users.manage']);
  assert.strictEqual(rightFor('POST', '/api/users/3/history'), null);
  assert.strictEqual(rightFor('GET', '/api/me'), 'any');
  assert.strictEqual(rightFor('GET', '/api/me/admins'), 'any'); // yopiq sahifa: kimga aytish
  assert.strictEqual(rightFor('GET', '/api/me/adminsx'), null);
  assert.strictEqual(rightFor('POST', '/api/me/password'), 'any');
  // Xaritada yo'q yo'l — yopiq (yangi sahifa ruxsati unutilsa ochiq qolmasin)
  assert.strictEqual(rightFor('GET', '/api/a/yangi-sahifa'), null);
  assert.strictEqual(rightFor('POST', '/api/a/overview'), null);
  assert.strictEqual(rightFor('DELETE', '/api/manage/employees/4'), null);
  assert.strictEqual(rightFor('GET', '/api/manage/boshqa'), null);
  assert.strictEqual(rightFor('GET', '/api/a/employees/../users'), null);

  // Sozlamalar (2026-12-09): faqat settings.manage; admin va rahbarda bor, kuzatuvchi shablonida yo'q
  for (const [m, path] of [['GET', '/api/settings/trello'], ['POST', '/api/settings/trello/departments'],
    ['POST', '/api/settings/trello/departments/81'], ['DELETE', '/api/settings/trello/departments/81'],
    ['POST', '/api/settings/trello/settings'], ['POST', '/api/settings/trello/reminders'],
    ['PUT', '/api/settings/trello/reminders/0'], ['DELETE', '/api/settings/trello/reminders/1'],
    ['POST', '/api/settings/trello/rules'], ['POST', '/api/settings/trello/rules/5'], ['DELETE', '/api/settings/trello/rules/5']]) {
    assert.deepStrictEqual(rightFor(m, path), ['settings.manage'], `${m} ${path}`);
  }
  assert.strictEqual(rightFor('DELETE', '/api/settings/trello/settings'), null);
  assert.strictEqual(rightFor('PUT', '/api/settings/trello/departments/81'), null);
  assert.strictEqual(rightFor('POST', '/api/settings/trello/departments/81/chain'), null);
  assert(can(rightsOf({ employee_role: 'supervisor' }), 'settings.manage'));
  assert(!can(rightsOf({ employee_role: null, pages: TEMPLATES.viewer.pages, actions: TEMPLATES.viewer.actions }), 'settings.manage'));
  // Vazifa bot (2026-12-09): berish/boshqarish — vazifa.manage, sozlama/guruh — settings.manage
  for (const [m, path] of [['GET', '/api/vazifa/options'], ['POST', '/api/vazifa/tasks'],
    ...['approve', 'back', 'cancel', 'deadline', 'reassign'].map((a) => ['POST', `/api/vazifa/tasks/12/${a}`])]) {
    assert.deepStrictEqual(rightFor(m, path), ['vazifa.manage'], `${m} ${path}`);
  }
  for (const [m, path] of [['GET', '/api/vazifa/settings'], ['PUT', '/api/vazifa/settings'], ['DELETE', '/api/vazifa/groups/3']]) {
    assert.deepStrictEqual(rightFor(m, path), ['settings.manage'], `${m} ${path}`);
  }
  assert.strictEqual(rightFor('POST', '/api/vazifa/tasks/12/delete'), null);
  assert.strictEqual(rightFor('DELETE', '/api/vazifa/tasks/12'), null);
  assert.strictEqual(rightFor('POST', '/api/vazifa/settings'), null);
  assert(can(rightsOf({ employee_role: 'admin' }), 'vazifa.manage'));
  // Lavozimlar (2026-12-09): ro'yxat — xodim formasi yoki sozlamalar; qo'shish/o'chirish — settings.manage
  assert.deepStrictEqual(rightFor('GET', '/api/employees/titles'), ['employee.add', 'employee.edit', 'settings.manage']);
  assert.deepStrictEqual(rightFor('POST', '/api/employees/titles'), ['settings.manage']);
  assert.deepStrictEqual(rightFor('DELETE', '/api/employees/titles/3'), ['settings.manage']);
  assert.strictEqual(rightFor('PUT', '/api/employees/titles/3'), null);
  assert.deepStrictEqual(rightFor('POST', '/api/employees'), ['employee.add']);
  // Checklist bot (2026-12-09): savollar — checklist.manage; sozlama, rahbar, nazoratchi — settings.manage
  for (const [m, path] of [['GET', '/api/checklist/questions'], ['POST', '/api/checklist/questions'],
    ['PUT', '/api/checklist/questions/7'], ['DELETE', '/api/checklist/questions/7'], ['POST', '/api/checklist/questions/7/up']]) {
    assert.deepStrictEqual(rightFor(m, path), ['checklist.manage'], `${m} ${path}`);
  }
  for (const [m, path] of [['GET', '/api/checklist/settings'], ['PUT', '/api/checklist/settings'],
    ['PUT', '/api/checklist/leaders/4'], ['PUT', '/api/checklist/viewers/4']]) {
    assert.deepStrictEqual(rightFor(m, path), ['settings.manage'], `${m} ${path}`);
  }
  assert.strictEqual(rightFor('DELETE', '/api/checklist/viewers/4'), null);
  assert.strictEqual(rightFor('POST', '/api/checklist/questions/7/down'), null);
  assert.strictEqual(rightFor('POST', '/api/checklist/settings'), null);
  assert(can(rightsOf({ employee_role: 'supervisor' }), 'checklist.manage'));
  assert(!can(rightsOf({ employee_role: null, pages: TEMPLATES.viewer.pages, actions: TEMPLATES.viewer.actions }), 'checklist.manage'));
  assert(!can(rightsOf({ employee_role: null, pages: TEMPLATES.viewer.pages, actions: TEMPLATES.viewer.actions }), 'vazifa.manage'));

  // O'z huquqidan ortiq bera olmaydi
  const lim = { full: false, pages: ['orders'], actions: ['users.manage'] };
  assert(canManage(lim, 7, null, { pages: ['orders', 'tasks'], actions: [] }));             // tasks unda yo'q
  assert(canManage(lim, 7, null, { pages: [], actions: ['penalty.cancel'] }));              // amal unda yo'q
  assert(canManage(lim, 7, { id: 7, full: false }, { pages: [], actions: [] }));            // o'zini
  assert(canManage(lim, 7, { id: 9, full: true }, { pages: [], actions: [] }));             // to'liq huquqli
  assert.strictEqual(canManage(lim, 7, null, { pages: ['orders'], actions: ['users.manage'] }), null);
  assert.strictEqual(canManage(lim, 7, { id: 9, full: false, pages: ['orders'], actions: [] }, null), null); // faqat holat/parol
  // Ruxsati ko'proq loginning parolini almashtirib, uning nomidan kirib bo'lmaydi (2026-12-12 audit)
  assert(canManage(lim, 7, { id: 9, full: false, pages: ['orders'], actions: ['settings.manage'] }, null));
  assert(canManage(lim, 7, { id: 9, full: false, pages: ['tasks'], actions: [] }, null));
  // Xodim: admin/rahbar bo'lmagan login hech kimni admin/rahbar qilmaydi, ularga va o'ziga tegmaydi
  const head = { employee_id: 5, rights: rightsOf({ pages: TEMPLATES.head.pages, actions: TEMPLATES.head.actions }) };
  assert(employeeDenied(head, { id: 5, role: 'worker' }, 'admin'));   // o'zini admin qilish
  assert(employeeDenied(head, { id: 5, role: 'worker' }, 'worker'));  // o'zini umuman
  assert(employeeDenied(head, { id: 6, role: 'worker' }, 'supervisor'));
  assert(employeeDenied(head, { id: 6, role: 'admin' }, null));       // adminni bo'shatish
  assert(employeeDenied(head, null, 'admin'));                        // yangi admin qo'shish
  assert.strictEqual(employeeDenied(head, { id: 6, role: 'worker' }, 'brigadier'), null);
  assert.strictEqual(employeeDenied(head, null, 'worker'), null);
  assert.strictEqual(employeeDenied({ employee_id: 1, rights: rightsOf({ employee_role: 'admin' }) }, { id: 1, role: 'admin' }, 'admin'), null);
  const boss = { full: true, pages: [], actions: [] };
  assert.strictEqual(canManage(boss, 1, { id: 9, full: true }, { pages: ['tasks'], actions: ['penalty.cancel'] }), null);
  assert(canManage(boss, 1, { id: 1, full: true }, null)); // o'zini o'chira olmaydi (to'liq huquqli ham)

  // Login nomi
  assert.strictEqual(normLogin(' Bahrom '), 'bahrom');
  assert.strictEqual(normLogin('ali.v_2-x'), 'ali.v_2-x');
  for (const bad of ['admin', 'ADMIN', 'a b', 'ab', 'x'.repeat(33), 'ali@', '', null, 'алі']) assert.strictEqual(normLogin(bad), null, String(bad));

  // Parol
  const h = await hashPassword('parol1234');
  assert(h.startsWith('scrypt$'));
  assert(await verifyPassword('parol1234', h));
  assert(!(await verifyPassword('parol1235', h)));
  assert(!(await verifyPassword('parol1234', 'buzuq')));
  assert.notStrictEqual(await hashPassword('parol1234'), h); // tuz har safar boshqa

  console.log('test_access: OK');
})().catch((e) => { console.error(e); process.exit(1); });
