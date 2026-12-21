// ตัวช่วยตั้งค่าครั้งแรก: เลือกชุดอุปกรณ์ → เพิ่มห้องจากเทมเพลต → เลือกชุดกฎการจอง → ได้ลิงก์ส่งพนักงาน
// ใช้ซ้ำได้จากหน้าห้องประชุม (เพิ่มจากเทมเพลต) และหน้าอุปกรณ์ (ชุดอุปกรณ์มาตรฐาน)
import { call } from '../api.js';
import { esc, toast, openModal, withBusy, copyText } from '../ui.js';
import { icon, renderIcons, mascot } from '../icons.js';
import { EQUIPMENT_PRESETS, ROOM_TEMPLATES, RULE_PRESETS, ruleSummary } from '../presets.js';

const STEP_TEXT = { equipment: 'อุปกรณ์', rooms: 'ห้องประชุม', rules: 'กฎการจอง' };
export const skipKey = (companyId) => `mrb-setup-skip-${companyId}`;

/**
 * @param {object} ctx session
 * @param {{ steps?: string[], onDone?: Function }} opts steps: ลำดับขั้นตอนจาก equipment / rooms / rules
 */
export async function openSetupWizard(ctx, { steps = ['equipment', 'rooms', 'rules'], onDone } = {}) {
  let status;
  try { status = await call('setupStatus'); } catch (err) { toast(err.thai, 'error'); return; }
  const eq = EQUIPMENT_PRESETS.map((e) => ({ ...e }));
  const rooms = [];
  let rule = steps.includes('rules') && status.rooms === 0 ? 'standard' : 'keep';
  let step = 0;
  let finished = false;
  const firstTime = status.rooms === 0 && steps.length === 3;

  const { el: m, close } = openModal({
    title: firstTime ? 'ตั้งค่าระบบครั้งแรก' : steps.length === 1 && steps[0] === 'equipment' ? 'เพิ่มชุดอุปกรณ์มาตรฐาน' : 'เพิ่มห้องจากเทมเพลต',
    wide: true,
    body: '<div id="sw-body"></div>',
    footer: '<span class="hint" id="sw-foot-note" style="margin-right:auto"></span><button type="button" class="btn" id="sw-back"></button><button type="button" class="btn btn-primary" id="sw-next"></button>',
    onClose: () => { if (firstTime && !finished) { try { localStorage.setItem(skipKey(ctx.companyId), '1'); } catch { /* ignore */ } } },
  });
  const body = m.querySelector('#sw-body');
  const back = m.querySelector('#sw-back');
  const next = m.querySelector('#sw-next');
  const note = m.querySelector('#sw-foot-note');
  const selectedKeys = () => new Set(eq.filter((e) => e.on).map((e) => e.key));
  const nameOf = (k) => eq.find((e) => e.key === k)?.name || k;

  const stepper = () => (steps.length > 1 ? `<ol class="sw-steps">${steps.map((s, i) =>
    `<li class="${i === step ? 'on' : i < step ? 'done' : ''}"><span>${i < step ? '✓' : i + 1}</span>${STEP_TEXT[s]}</li>`).join('')}</ol>` : '');

  const drawEquipment = () => `
    <p class="muted" style="margin:0">ติ๊กเฉพาะอุปกรณ์ที่บริษัทมีจริง แก้จำนวนได้ · <strong>ประจำห้อง</strong> = ติดตั้งอยู่ในห้อง · <strong>ยืมได้</strong> = ผู้จองขอยืมไปใช้ห้องใดก็ได้</p>
    <div class="sw-eq">${eq.map((e, i) => `
      <label class="sw-eq-row ${e.on ? 'on' : ''}">
        <input type="checkbox" data-eq="${i}" ${e.on ? 'checked' : ''}>
        <span class="sw-eq-name"><strong>${esc(e.name)}</strong>${e.description ? `<span class="hint">${esc(e.description)}</span>` : ''}</span>
        <span class="sw-eq-kind hint">${e.portable ? 'ยืมได้' : 'ประจำห้อง'}</span>
        <input type="number" class="input sw-qty" min="0" max="999" value="${e.quantity}" data-qty="${i}" aria-label="จำนวน ${esc(e.name)}">
      </label>`).join('')}</div>
    <p class="hint" style="margin:0">อุปกรณ์ที่ชื่อซ้ำกับที่มีอยู่แล้วจะไม่ถูกเพิ่มซ้ำ</p>`;

  const roomEq = (tpl) => ROOM_TEMPLATES.find((t) => t.key === tpl).equipment.filter((k) => selectedKeys().has(k));
  const drawRooms = () => {
    const left = status.roomsLeft - rooms.length;
    return `
    <p class="muted" style="margin:0">เลือกแบบห้องแล้วแก้ชื่อ ความจุ และชั้นให้ตรงกับของจริง อุปกรณ์จะใส่ให้ตามแบบห้องอัตโนมัติ</p>
    <div class="sw-quota ${left <= 0 ? 'full' : ''}">${icon('door-open')}<span>แพ็กเกจ ${esc(status.planLabel)} มีได้ ${status.maxRooms} ห้อง · มีแล้ว ${status.rooms} · ${left > 0 ? `เพิ่มได้อีก <strong>${left}</strong> ห้อง` : '<strong>เพิ่มครบแล้ว</strong>'}</span></div>
    <div class="sw-tpls">${ROOM_TEMPLATES.map((t) => `
      <button type="button" class="sw-tpl" data-tpl="${t.key}" ${left <= 0 ? 'disabled' : ''} title="${esc(t.hint)}">
        <span class="sw-tpl-bar" style="background:${t.color}"></span>
        <strong>${esc(t.name)}</strong><span class="hint">${esc(t.hint)}</span>
        <span class="hint">${icon('users', 'style="width:14px;height:14px"')} ${t.capacity} คน${t.requiresApproval ? ' · ต้องอนุมัติ' : ''}</span>
        <span class="sw-add">${icon('plus')}เพิ่ม</span>
      </button>`).join('')}</div>
    ${rooms.length ? `<p class="tp-section" style="border:0;margin:.4rem 0 0;padding:0">ห้องที่จะเพิ่ม (${rooms.length})</p>
    <div class="sw-rooms">${rooms.map((r, i) => `
      <div class="sw-room" style="--c:${r.color}">
        <div class="sw-room-grid">
          <div class="field"><label>ชื่อห้อง</label><input class="input" data-r="${i}" data-f="name" value="${esc(r.name)}" maxlength="80"></div>
          <div class="field"><label>ความจุ (คน)</label><input class="input" type="number" min="1" max="1000" data-r="${i}" data-f="capacity" value="${r.capacity}"></div>
          <div class="field"><label>ชั้น / สถานที่</label><input class="input" data-r="${i}" data-f="location" value="${esc(r.location)}" placeholder="เช่น ชั้น 2" maxlength="120"></div>
        </div>
        <div class="row" style="gap:.5rem;justify-content:space-between">
          <div class="chips">${roomEq(r.tpl).map((k) => `<span class="chip">${esc(nameOf(k))}</span>`).join('') || '<span class="hint">ไม่มีอุปกรณ์ประจำห้อง</span>'}</div>
          <div class="row" style="gap:.5rem;flex-wrap:nowrap">
            <label class="check"><input type="checkbox" data-r="${i}" data-f="requiresApproval" ${r.requiresApproval ? 'checked' : ''}> ต้องอนุมัติ</label>
            <button type="button" class="btn btn-sm btn-ghost" data-del="${i}">${icon('trash-2')}เอาออก</button>
          </div>
        </div>
      </div>`).join('')}</div>` : `<div class="sw-empty">${mascot('wait', 'cartoon')}<span class="hint">กดเลือกแบบห้องด้านบน เพื่อเพิ่มห้องแรก</span></div>`}`;
  };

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
    if (steps.includes('equipment')) parts.push(`อุปกรณ์ ${eq.filter((e) => e.on).length} รายการ`);
    if (steps.includes('rooms')) parts.push(`ห้อง ${rooms.length} ห้อง`);
    if (steps.includes('rules')) parts.push(rule === 'keep' ? 'กฎเดิม' : `กฎ "${RULE_PRESETS.find((p) => p.key === rule).name}"`);
    return parts.join(' · ');
  };

  const draw = () => {
    const s = steps[step];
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
    if (t.dataset.eq !== undefined) { eq[t.dataset.eq].on = t.checked; t.closest('.sw-eq-row').classList.toggle('on', t.checked); }
    if (t.dataset.qty !== undefined) eq[t.dataset.qty].quantity = Math.max(0, Math.min(999, Number(t.value) || 0));
    if (t.dataset.r !== undefined) {
      const r = rooms[t.dataset.r];
      if (t.dataset.f === 'requiresApproval') r.requiresApproval = t.checked;
      else if (t.dataset.f === 'capacity') r.capacity = Math.max(1, Math.min(1000, Number(t.value) || 1));
      else r[t.dataset.f] = t.value;
    }
  });
  body.addEventListener('input', (e) => { const t = e.target; if (t.dataset.r !== undefined && (t.dataset.f === 'name' || t.dataset.f === 'location')) rooms[t.dataset.r][t.dataset.f] = t.value; });
  body.addEventListener('click', (e) => {
    const tpl = e.target.closest('[data-tpl]');
    if (tpl && !tpl.disabled) {
      const t = ROOM_TEMPLATES.find((x) => x.key === tpl.dataset.tpl);
      const same = rooms.filter((r) => r.tpl === t.key).length;
      rooms.push({ tpl: t.key, name: same ? `${t.name} ${same + 1}` : t.name, capacity: t.capacity, location: '', requiresApproval: t.requiresApproval, color: t.color });
      draw();
      body.querySelector(`.sw-room:last-child input[data-f="name"]`)?.focus();
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) { rooms.splice(Number(del.dataset.del), 1); draw(); return; }
    const rb = e.target.closest('[data-rule]');
    if (rb) { rule = rb.dataset.rule; draw(); }
  });

  back.addEventListener('click', () => { if (step === 0) close(); else { step -= 1; draw(); } });

  async function save() {
    const want = new Set();
    rooms.forEach((r) => roomEq(r.tpl).forEach((k) => want.add(k)));
    const payload = {
      // อุปกรณ์: ที่ติ๊กไว้ (ขั้นอุปกรณ์) + ที่ห้องใช้ (ถ้าไม่มีขั้นอุปกรณ์ จะผูกเฉพาะที่ห้องต้องใช้)
      equipment: eq.filter((e) => (steps.includes('equipment') ? e.on : want.has(e.key)))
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
