// ตัวช่วยตั้งค่าครั้งแรก: บอกจำนวนห้อง → (เลือกอุปกรณ์ หรือข้ามไปก่อน) → เลือกชุดกฎการจอง → ได้ลิงก์ส่งพนักงาน
// ใช้ซ้ำได้จากหน้าห้องประชุม (เพิ่มจากเทมเพลต) และหน้าอุปกรณ์ (ชุดอุปกรณ์มาตรฐาน)
import { call } from '../api.js';
import { esc, toast, openModal, withBusy, copyText } from '../ui.js';
import { icon, renderIcons, mascot } from '../icons.js';
import { EQUIPMENT_PRESETS, ROOM_TEMPLATES, RULE_PRESETS, ruleSummary } from '../presets.js';

const STEP_TEXT = { equipment: 'อุปกรณ์', rooms: 'ห้องประชุม', rules: 'กฎการจอง' };
export const skipKey = (companyId) => `mrb-setup-skip-${companyId}`;

/**
 * @param {object} ctx session
 * @param {{ steps?: string[], onDone?: Function }} opts steps: ลำดับขั้นตอนจาก rooms / equipment / rules
 */
export async function openSetupWizard(ctx, { steps = ['rooms', 'equipment', 'rules'], onDone } = {}) {
  let status;
  let existingNames = new Set();
  try {
    const [st, list] = await Promise.all([call('setupStatus'), call('listRooms').catch(() => [])]);
    status = st;
    existingNames = new Set((Array.isArray(list) ? list : list.rooms || []).map((r) => r.name.trim().toLowerCase()));
  } catch (err) { toast(err.thai, 'error'); return; }
  const eq = EQUIPMENT_PRESETS.map((e) => ({ ...e }));
  const rooms = [];
  let skipEquipment = false;
  let eqTouched = false; // ผู้ใช้ปรับรายการอุปกรณ์เองแล้ว (ไม่ต้องเลือกให้อัตโนมัติตามแบบห้อง)
  const MAX_AT_ONCE = Math.min(20, status.roomsLeft);
  const tplOf = (key) => ROOM_TEMPLATES.find((t) => t.key === key);
  /** ชื่อห้องที่ไม่ซ้ำทั้งกับห้องที่มีอยู่และห้องที่กำลังเพิ่ม (ยกเว้นแถวที่ระบุ) */
  const uniqueName = (base, skip = -1) => {
    const taken = new Set([...existingNames, ...rooms.filter((_, i) => i !== skip).map((r) => r.name.trim().toLowerCase())]);
    if (!taken.has(base.toLowerCase())) return base;
    for (let n = 2; ; n += 1) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
  };
  const newRoom = (tplKey) => {
    const t = tplOf(tplKey);
    return { tpl: t.key, name: uniqueName(t.name), autoName: true, capacity: t.capacity, location: '', requiresApproval: t.requiresApproval, color: t.color };
  };
  const setCount = (n) => {
    n = Math.max(0, Math.min(MAX_AT_ONCE, n));
    while (rooms.length < n) rooms.push(newRoom(rooms.length === 0 ? 'small' : rooms.length === 1 ? 'large' : 'huddle'));
    rooms.length = n;
  };
  if (steps[0] === 'rooms' && MAX_AT_ONCE > 0) setCount(1);
  let rule = steps.includes('rules') && status.rooms === 0 ? 'standard' : 'keep';
  let step = 0;
  let finished = false;
  const firstTime = status.rooms === 0 && steps.length === 3;
  // อุปกรณ์ที่ห้องต้องใช้ตามแบบห้อง: ติ๊กให้อัตโนมัติเมื่อเข้าขั้นอุปกรณ์ (ถ้ายังไม่เคยแก้เอง)
  const syncEqFromRooms = () => {
    if (eqTouched || !steps.includes('rooms')) return;
    const need = new Set(rooms.flatMap((r) => tplOf(r.tpl).equipment));
    eq.forEach((e) => { e.on = need.has(e.key); });
  };

  const { el: m, close } = openModal({
    title: firstTime ? 'ตั้งค่าระบบครั้งแรก' : steps.length === 1 && steps[0] === 'equipment' ? 'เพิ่มชุดอุปกรณ์มาตรฐาน' : 'เพิ่มห้องจากเทมเพลต',
    wide: true,
    body: '<div id="sw-body"></div>',
    footer: '<span class="hint" id="sw-foot-note" style="margin-right:auto"></span><button type="button" class="btn" id="sw-back"></button><button type="button" class="btn" id="sw-skip" hidden>ข้าม เพิ่มภายหลัง</button><button type="button" class="btn btn-primary" id="sw-next"></button>',
    onClose: () => { if (firstTime && !finished) { try { localStorage.setItem(skipKey(ctx.companyId), '1'); } catch { /* ignore */ } } },
  });
  const body = m.querySelector('#sw-body');
  const back = m.querySelector('#sw-back');
  const next = m.querySelector('#sw-next');
  const skipBtn = m.querySelector('#sw-skip');
  const note = m.querySelector('#sw-foot-note');
  const selectedKeys = () => new Set(eq.filter((e) => e.on).map((e) => e.key));
  const nameOf = (k) => eq.find((e) => e.key === k)?.name || k;

  const stepper = () => (steps.length > 1 ? `<ol class="sw-steps">${steps.map((s, i) =>
    `<li class="${i === step ? 'on' : i < step ? 'done' : ''}"><span>${i < step ? '✓' : i + 1}</span>${STEP_TEXT[s]}</li>`).join('')}</ol>` : '');

  const drawEquipment = () => `
    <p class="muted" style="margin:0">${steps.includes('rooms') ? 'ระบบติ๊กอุปกรณ์ตามแบบห้องที่เลือกไว้ให้แล้ว ' : ''}ติ๊กเฉพาะที่บริษัทมีจริง แก้จำนวนได้ · <strong>ประจำห้อง</strong> = ติดตั้งอยู่ในห้อง · <strong>ยืมได้</strong> = ผู้จองขอยืมไปใช้ห้องใดก็ได้</p>
    ${steps.length > 1 ? '<p class="hint" style="margin:0">ยังไม่แน่ใจ? กด <strong>"ข้าม เพิ่มภายหลัง"</strong> ได้ แล้วค่อยเพิ่มที่เมนู "อุปกรณ์" ทีหลัง</p>' : ''}
    <div class="sw-eq">${eq.map((e, i) => `
      <label class="sw-eq-row ${e.on ? 'on' : ''}">
        <input type="checkbox" data-eq="${i}" ${e.on ? 'checked' : ''}>
        <span class="sw-eq-name"><strong>${esc(e.name)}</strong>${e.description ? `<span class="hint">${esc(e.description)}</span>` : ''}</span>
        <span class="sw-eq-kind hint">${e.portable ? 'ยืมได้' : 'ประจำห้อง'}</span>
        <input type="number" class="input sw-qty" min="0" max="999" value="${e.quantity}" data-qty="${i}" aria-label="จำนวน ${esc(e.name)}">
      </label>`).join('')}</div>
    <p class="hint" style="margin:0">อุปกรณ์ที่ชื่อซ้ำกับที่มีอยู่แล้วจะไม่ถูกเพิ่มซ้ำ</p>`;

  const roomEq = (tpl) => (skipEquipment ? [] : tplOf(tpl).equipment.filter((k) => selectedKeys().has(k)));
  const drawRooms = () => `
    <div class="sw-count">
      <label for="sw-count" class="h3" style="margin:0">บริษัทมีห้องประชุมกี่ห้อง${status.rooms ? 'ที่จะเพิ่ม' : ''}?</label>
      <div class="sw-stepper">
        <button type="button" class="btn btn-icon" data-count="-1" aria-label="ลดจำนวนห้อง" ${rooms.length <= (steps[0] === 'rooms' ? 1 : 0) ? 'disabled' : ''}>${icon('minus')}</button>
        <input id="sw-count" class="input" type="number" min="1" max="${MAX_AT_ONCE}" value="${rooms.length}" inputmode="numeric">
        <button type="button" class="btn btn-icon" data-count="1" aria-label="เพิ่มจำนวนห้อง" ${rooms.length >= MAX_AT_ONCE ? 'disabled' : ''}>${icon('plus')}</button>
        <span class="hint">ห้อง</span>
      </div>
      ${status.rooms ? `<span class="hint">ตอนนี้มีอยู่แล้ว ${status.rooms} ห้อง</span>` : ''}
    </div>
    <p class="muted" style="margin:0">เลือกแบบห้องให้แต่ละห้อง แล้วแก้ชื่อ ความจุ และชั้นให้ตรงกับของจริง (แก้ภายหลังได้)</p>
    <div class="sw-rooms">${rooms.map((r, i) => `
      <div class="sw-room" style="--c:${r.color}">
        <div class="sw-room-head"><span class="sw-room-no">${i + 1}</span>
          <select class="input" data-r="${i}" data-f="tpl" aria-label="แบบห้องที่ ${i + 1}">${ROOM_TEMPLATES.map((t) => `<option value="${t.key}" ${t.key === r.tpl ? 'selected' : ''}>${esc(t.name)} · ${t.capacity} คน</option>`).join('')}</select></div>
        <div class="sw-room-grid">
          <div class="field"><label>ชื่อห้อง</label><input class="input" data-r="${i}" data-f="name" value="${esc(r.name)}" maxlength="80"></div>
          <div class="field"><label>ความจุ (คน)</label><input class="input" type="number" min="1" max="1000" data-r="${i}" data-f="capacity" value="${r.capacity}"></div>
          <div class="field"><label>ชั้น / สถานที่</label><input class="input" data-r="${i}" data-f="location" value="${esc(r.location)}" placeholder="เช่น ชั้น 2" maxlength="120"></div>
        </div>
        <label class="check"><input type="checkbox" data-r="${i}" data-f="requiresApproval" ${r.requiresApproval ? 'checked' : ''}> ต้องให้ผู้ดูแลอนุมัติก่อนใช้ห้อง</label>
      </div>`).join('')}</div>`;

  const drawRules = () => `
    <p class="muted" style="margin:0">เลือกชุดกฎเริ่มต้น ปรับรายละเอียดเพิ่มได้ภายหลังที่เมนู "กฎการจอง"</p>
    <div class="sw-rules">${RULE_PRESETS.map((p) => `
      <button type="button" class="sw-rule" data-rule="${p.key}" aria-pressed="${rule === p.key}">
        <strong>${esc(p.name)}</strong><span class="hint">${esc(p.hint)}</span>
        <ul>${ruleSummary(p.values).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
      </button>`).join('')}
      <button type="button" class="sw-rule" data-rule="keep" aria-pressed="${rule === 'keep'}">
        <strong>ไม่เปลี่ยน</strong><span class="hint">ใช้กฎปัจจุบันของบริษัท</span>
        <ul><li>${esc(ruleSummary(ctx.settings).join(' · '))}</li></ul>
      </button></div>`;

  const summary = () => {
    const parts = [];
    if (steps.includes('equipment')) parts.push(skipEquipment ? 'อุปกรณ์: เพิ่มภายหลัง' : `อุปกรณ์ ${eq.filter((e) => e.on).length} รายการ`);
    if (steps.includes('rooms')) parts.push(`ห้อง ${rooms.length} ห้อง`);
    if (steps.includes('rules')) parts.push(rule === 'keep' ? 'กฎเดิม' : `กฎ "${RULE_PRESETS.find((p) => p.key === rule).name}"`);
    return parts.join(' · ');
  };

  const draw = () => {
    const s = steps[step];
    if (s === 'equipment') syncEqFromRooms();
    skipBtn.hidden = !(s === 'equipment' && steps.length > 1);
    body.innerHTML = `${stepper()}<div class="stack" style="gap:.8rem">${s === 'equipment' ? drawEquipment() : s === 'rooms' ? drawRooms() : drawRules()}</div>`;
    const last = step === steps.length - 1;
    back.textContent = step === 0 ? 'ข้าม' : 'ย้อนกลับ';
    back.hidden = step === 0 && !firstTime;
    next.innerHTML = last ? `${icon('check')}${firstTime ? 'ตั้งค่าเลย' : 'บันทึก'}` : `ถัดไป ${icon('chevron-right')}`;
    note.textContent = last ? summary() : '';
    renderIcons(m);
  };

  body.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.eq !== undefined) { eqTouched = true; eq[t.dataset.eq].on = t.checked; t.closest('.sw-eq-row').classList.toggle('on', t.checked); }
    if (t.dataset.qty !== undefined) { eqTouched = true; eq[t.dataset.qty].quantity = Math.max(0, Math.min(999, Number(t.value) || 0)); }
    if (t.id === 'sw-count') { setCount(Number(t.value) || 1); draw(); return; }
    if (t.dataset.r !== undefined) {
      const r = rooms[t.dataset.r];
      if (t.dataset.f === 'tpl') {
        const tpl = tplOf(t.value);
        const old = tplOf(r.tpl);
        if (r.autoName || r.name === old.name) { r.name = uniqueName(tpl.name, Number(t.dataset.r)); r.autoName = true; }
        Object.assign(r, { tpl: tpl.key, capacity: tpl.capacity, requiresApproval: tpl.requiresApproval, color: tpl.color });
        eqTouched = false;
        draw();
        return;
      }
      if (t.dataset.f === 'requiresApproval') r.requiresApproval = t.checked;
      else if (t.dataset.f === 'capacity') r.capacity = Math.max(1, Math.min(1000, Number(t.value) || 1));
      else r[t.dataset.f] = t.value;
    }
  });
  body.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.r !== undefined && (t.dataset.f === 'name' || t.dataset.f === 'location')) {
      rooms[t.dataset.r][t.dataset.f] = t.value;
      if (t.dataset.f === 'name') rooms[t.dataset.r].autoName = false;
    }
  });
  body.addEventListener('click', (e) => {
    const c = e.target.closest('[data-count]');
    if (c && !c.disabled) { setCount(rooms.length + Number(c.dataset.count)); eqTouched = false; draw(); return; }
    const rb = e.target.closest('[data-rule]');
    if (rb) { rule = rb.dataset.rule; draw(); }
  });

  back.addEventListener('click', () => { if (step === 0) close(); else { step -= 1; if (steps[step] === 'equipment') skipEquipment = false; draw(); } });
  skipBtn.addEventListener('click', () => {
    skipEquipment = true;
    if (step < steps.length - 1) { step += 1; draw(); } else save();
  });

  async function save() {
    const want = new Set();
    rooms.forEach((r) => roomEq(r.tpl).forEach((k) => want.add(k)));
    const payload = {
      // อุปกรณ์: ที่ติ๊กไว้ (ขั้นอุปกรณ์) + ที่ห้องใช้ (ถ้าไม่มีขั้นอุปกรณ์ จะผูกเฉพาะที่ห้องต้องใช้)
      equipment: skipEquipment ? [] : eq.filter((e) => (steps.includes('equipment') ? e.on : want.has(e.key)))
        .map(({ key, name, description, quantity, portable }) => ({ key, name, description, quantity, portable })),
      rooms: rooms.map((r) => ({ name: r.name.trim(), capacity: r.capacity, location: r.location.trim(), requiresApproval: r.requiresApproval, color: r.color, equipmentKeys: roomEq(r.tpl) })),
    };
    if (rule !== 'keep') payload.settings = RULE_PRESETS.find((p) => p.key === rule).values;
    if (!payload.equipment.length && !payload.rooms.length && !payload.settings) { toast('ยังไม่ได้เลือกอะไร', 'warning'); return; }
    if (payload.rooms.some((r) => !r.name)) { toast('กรุณาตั้งชื่อห้องให้ครบ', 'warning'); return; }
    await withBusy(next, async () => {
      try {
        const res = await call('applySetup', payload);
        finished = true;
        try { localStorage.removeItem(skipKey(ctx.companyId)); } catch { /* ignore */ }
        if (payload.settings && res.settings) Object.assign(ctx.settings, res.settings);
        document.dispatchEvent(new Event('data-changed'));
        onDone?.(res);
        await showDone(res);
      } catch (err) { toast(err.thai, 'error'); }
    });
  }

  async function showDone(res) {
    const lines = [];
    if (res.roomsAdded) lines.push(`เพิ่มห้อง ${res.roomsAdded} ห้อง: ${res.rooms.map((r) => r.name).join(', ')}`);
    if (res.equipmentAdded) lines.push(`เพิ่มอุปกรณ์ ${res.equipmentAdded} รายการ`);
    if (res.equipmentReused) lines.push(`ใช้อุปกรณ์ที่มีอยู่แล้ว ${res.equipmentReused} รายการ`);
    if (skipEquipment) lines.push('อุปกรณ์: เพิ่มได้ภายหลังที่เมนู "อุปกรณ์" (มีปุ่มชุดอุปกรณ์มาตรฐาน)');
    if (res.settings) lines.push(`ตั้งกฎการจองแบบ "${RULE_PRESETS.find((p) => p.key === rule).name}"`);
    let join = null;
    if (firstTime) join = await call('getJoinSettings').catch(() => null);
    body.innerHTML = `<div class="stack" style="justify-items:center;text-align:center;gap:.6rem">
      ${mascot('party', 'cartoon')}<h3 class="h3">เรียบร้อย พร้อมใช้งานแล้ว</h3>
      <ul class="hint" style="margin:0;padding:0;list-style:none;line-height:1.9">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      ${join?.link ? `<div class="stack" style="gap:.4rem;width:100%;max-width:560px;text-align:left;margin-top:.4rem">
        <strong>ขั้นต่อไป: ส่งลิงก์นี้ให้พนักงาน</strong>
        <div class="row join-row"><input class="input" readonly value="${esc(join.link)}" aria-label="ลิงก์เข้าร่วม"><button type="button" class="btn" data-copy-join>${icon('copy')}คัดลอก</button></div>
        <span class="hint">ดู QR และตั้งโดเมนอีเมลบริษัทได้ที่เมนู "ผู้ใช้งาน"</span></div>` : ''}
    </div>`;
    body.querySelector('[data-copy-join]')?.addEventListener('click', () => copyText(join.link));
    note.textContent = '';
    back.hidden = true;
    next.innerHTML = `${icon('check')}เสร็จสิ้น`;
    next.onclick = () => close();
    renderIcons(m);
  }

  next.addEventListener('click', () => {
    if (finished) return;
    const s = steps[step];
    if (s === 'equipment' && !eq.some((e) => e.on) && steps.length === 1) { toast('กรุณาเลือกอุปกรณ์อย่างน้อย 1 รายการ', 'warning'); return; }
    if (s === 'rooms' && rooms.some((r) => !r.name.trim())) { toast('กรุณาตั้งชื่อห้องให้ครบ', 'warning'); return; }
    if (s === 'equipment') skipEquipment = false;
    if (step < steps.length - 1) { step += 1; draw(); body.scrollIntoView({ block: 'start' }); return; }
    save();
  });

  draw();
}

/** เปิดตัวช่วยอัตโนมัติสำหรับ Admin เมื่อบริษัทยังไม่มีห้อง (ปิดไปแล้วจะไม่ถามซ้ำ — เปิดเองได้จากหน้าห้องประชุม) */
export async function maybeAutoSetup(ctx) {
  if (!ctx.isAdmin) return;
  try { if (localStorage.getItem(skipKey(ctx.companyId))) return; } catch { return; }
  const s = await call('setupStatus').catch(() => null);
  if (s && s.rooms === 0) openSetupWizard(ctx);
}
