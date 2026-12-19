/* ===== Step Navigation (sns-inquiry desktop) ===== */
let currentStep = 1;

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function goStep(n) {
  // Validate before moving forward
  if (n > currentStep) {
    if (!validateStep(currentStep)) return;
  }

  currentStep = n;

  // Panels
  document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('active'));
  const target = document.querySelector(`.step-panel[data-panel="${n}"]`);
  if (target) {
    target.classList.remove('active');
    // Force reflow for re-animation
    void target.offsetHeight;
    target.classList.add('active');
  }

  // Progress dots
  document.querySelectorAll('.progress-step').forEach(s => {
    const sn = +s.dataset.step;
    s.classList.remove('active', 'done');
    s.removeAttribute('aria-current');
    if (sn < n) s.classList.add('done');
    else if (sn === n) { s.classList.add('active'); s.setAttribute('aria-current', 'step'); }
  });

  // Progress lines
  document.querySelectorAll('.progress-line').forEach(l => {
    const ln = +l.dataset.line;
    l.classList.toggle('filled', ln < n);
  });

  // Scroll to top of card
  document.querySelector('.form-card').scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });

  // The button that was pressed is now hidden: move keyboard focus to the new step's heading
  const heading = target && target.querySelector('[data-step-title]');
  if (heading) heading.focus({ preventScroll: true });
}

function fieldLabel(el) {
  const wrap = el.closest('.p-field, .field');
  const label = wrap && wrap.querySelector('.p-label, .field-label');
  // the label text without its "(optional)" note
  return label ? (label.firstChild && label.firstChild.nodeType === 3 ? label.firstChild.textContent : label.textContent).trim() : 'this field';
}

// Toasts come from the inquiry module; if it failed to load, the inline error below still says what is wrong
function notify(title, msg) {
  if (typeof window.toast === 'function') window.toast(title, msg, 'bad');
}

// Error written under the field (p.p-error, id "<field>-err") and linked to it with aria-describedby
function clearFieldError(el) {
  if (!el || !el.id) return;
  const err = document.getElementById(`${el.id}-err`);
  if (err) err.remove();
  const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== `${el.id}-err`);
  if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
  else el.removeAttribute('aria-describedby');
}

function markInvalid(el, msg) {
  el.setAttribute('aria-invalid', 'true');
  if (msg && el.id) {
    clearFieldError(el);
    const err = document.createElement('p');
    err.className = 'p-error';
    err.id = `${el.id}-err`;
    err.textContent = msg;
    const wrap = el.closest('.p-field');
    const hint = wrap && wrap.querySelector('.p-hint');
    // after the control, ahead of any hint line
    if (hint && hint.parentNode === el.parentNode) hint.before(err);
    else el.after(err);
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    ids.push(err.id);
    el.setAttribute('aria-describedby', ids.join(' '));
  }
  el.focus();
}

function validateStep(step) {
  if (step === 1) {
    const fields = ['contactName', 'businessName', 'email', 'phone', 'location', 'companySize'];
    for (const id of fields) {
      const el = document.getElementById(id);
      if (!el.value.trim()) {
        const label = fieldLabel(el);
        const msg = `Please fill in ${label.charAt(0).toLowerCase()}${label.slice(1)}.`;
        markInvalid(el, msg);
        notify('Missing field', msg);
        return false;
      }
    }
    // Phone validation
    const phoneRaw = document.getElementById('phone').value;
    const digits = phoneRaw.replace(/\D/g, '');
    let d = digits;
    if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
    const fakes = ['0000000000','1111111111','2222222222','3333333333','4444444444','5555555555','6666666666','7777777777','8888888888','9999999999','1234567890'];
    // US area codes never start with 0 or 1 (the server checks the same)
    if (d.length !== 10 || fakes.includes(d) || !/^[2-9]/.test(d)) {
      markInvalid(document.getElementById('phone'), 'Enter a valid 10-digit US phone number.');
      notify('Invalid phone', 'Enter a valid 10-digit US phone number.');
      return false;
    }
    // Email validation
    const email = document.getElementById('email').value.trim();
    // same rule as the server (inquiry-otp): at least two letters after the last dot
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      markInvalid(document.getElementById('email'), 'Enter a valid email address.');
      notify('Invalid email', 'Enter a valid email address.');
      return false;
    }
    return true;
  }
  if (step === 2) {
    const checked = document.querySelectorAll('input[name="help_with"]:checked');
    if (!checked.length) {
      const group = document.getElementById('helpWith');
      if (group) group.classList.add('is-invalid');
      notify('Select a service', 'Pick at least one option to continue.');
      return false;
    }
    return true;
  }
  return true;
}

// Buttons carry data-go="n" (inline onclick handlers are blocked by the page's Content-Security-Policy)
document.querySelectorAll('[data-go]').forEach(btn => {
  btn.addEventListener('click', () => goStep(+btn.dataset.go));
});

const inquiryForm = document.getElementById('sns-inquiry-form');
if (inquiryForm) {
  // A corrected field drops its error state
  const clearInvalid = e => {
    const el = e.target;
    if (el.getAttribute && el.getAttribute('aria-invalid') === 'true') {
      el.removeAttribute('aria-invalid');
      clearFieldError(el);
    }
    if (el.name === 'help_with') {
      const group = document.getElementById('helpWith');
      if (group) group.classList.remove('is-invalid');
    }
  };
  inquiryForm.addEventListener('input', clearInvalid);
  inquiryForm.addEventListener('change', clearInvalid);

  // Enter in a field on steps 1 and 2 moves to the next step instead of submitting the form
  inquiryForm.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || currentStep >= 3) return;
    const t = e.target;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'A') return;
    e.preventDefault();
    goStep(currentStep + 1);
  });
}

// Expose for other scripts
window.goStep = goStep;
window.validateStep = validateStep;
