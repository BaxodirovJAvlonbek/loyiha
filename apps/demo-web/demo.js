(function () {
  'use strict';
  var csrf = ''; var view = 'rooms'; var user;
  var provider = document.documentElement.getAttribute('data-transport') || 'cloudflare';
  var titles = { rooms: 'Xonalar', guests: 'Mijozlar', stays: 'Yashashlar', documents: 'Hujjatlar' };
  var states = { OCCUPIED: 'Band', VACANT: 'Bo‘sh', CLEAN: 'Toza', DIRTY: 'Iflos', ACTIVE: 'Faol', CHECKED_OUT: 'Ketgan', ISSUED: 'Chiqarilgan', OUT_OF_SERVICE: 'Xizmatdan tashqari' };
  function el(id) { return document.getElementById(id); }
  function message(value) { el('message').textContent = value || ''; }
  function loginScreen() { csrf = ''; user = null; el('access').hidden = true; el('login').hidden = false; el('workspace').hidden = true; el('logout').hidden = true; }
  function showError(error) {
    if (error.reauthRequired) {
      loginScreen(); el('login').hidden = true; el('access').hidden = false;
      el('login-form').elements.password.value = '';
      el('access-title').textContent = provider === 'ngrok' ? 'Tashqi kirishni tasdiqlang' : 'Email orqali kirishni tasdiqlang'; el('access-message').textContent = error.message;
      el('reauth-link').textContent = provider === 'ngrok' ? 'Demo manzilini qayta ochish' : 'Email orqali qayta tasdiqlash';
      el('reauth-link').hidden = false; message('');
    } else if (error.code === 'SESSION_REQUIRED') { loginScreen(); message('Demo seansi tugagan. Qayta kiring.'); }
    else message(error.message || 'So‘rov bajarilmadi. Qayta urinib ko‘ring.');
  }
  var request = window.HotelOSDemoApi.createClient({ provider: provider, csrf: function () { return csrf; } });
  async function call(path, method, data) {
    try { return await request(path, method, data); }
    catch (error) { showError(error); throw error; }
  }
  function money(value) { return new Intl.NumberFormat('uz-UZ').format(Number(value || 0)) + ' so‘m'; }
  function date(value) { return new Intl.DateTimeFormat('uz-UZ', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value)); }
  function cell(row, value) { var td = document.createElement('td'); if (value && value.nodeType) td.appendChild(value); else td.textContent = value === undefined || value === null ? '—' : String(value); row.appendChild(td); }
  function table(headers, rows) {
    el('table-head').textContent = ''; el('table-body').textContent = '';
    var head = document.createElement('tr'); headers.forEach(function (title) { var th = document.createElement('th'); th.scope = 'col'; th.textContent = title; head.appendChild(th); }); el('table-head').appendChild(head);
    rows.forEach(function (values) { var row = document.createElement('tr'); values.forEach(function (value) { cell(row, value); }); el('table-body').appendChild(row); });
    if (!rows.length) { var empty = document.createElement('tr'); cell(empty, 'Ma’lumot topilmadi'); el('table-body').appendChild(empty); }
  }
  async function load() {
    message(''); el('view-title').textContent = titles[view]; el('caption').textContent = titles[view] + ' — sun’iy demo ma’lumotlari'; el('guest-create').hidden = view !== 'guests';
    document.querySelectorAll('[data-view]').forEach(function (button) { if (button.getAttribute('data-view') === view) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
    if (view === 'rooms') { var rooms = await call('/rooms'); table(['Xona', 'Sig‘im', 'Holat', 'Tozalik', 'Bir kecha'], rooms.map(function (room) { return [room.number, room.capacity, room.operationalStatus === 'OUT_OF_SERVICE' ? states.OUT_OF_SERVICE : states[room.occupancy] || room.occupancy, states[room.cleanliness] || room.cleanliness, money(room.nightlyRate)]; })); }
    if (view === 'guests') { var guests = await call('/guests?pageSize=100'); table(['Ism', 'Familiya', 'Sun’iy pasport', 'Fuqarolik'], guests.items.map(function (guest) { return [guest.firstName, guest.lastName, guest.passportSeries + ' ' + guest.passportNumber, guest.nationality]; })); }
    if (view === 'stays') { var stays = await call('/stays?pageSize=100'); table(['Xona', 'Mehmon', 'Holat', 'Kelgan sana', 'Umumiy summa'], stays.items.map(function (stay) { return [stay.room.number, stay.guests.map(function (link) { return link.guest.firstName + ' ' + link.guest.lastName; }).join(', '), states[stay.status] || stay.status, date(stay.actualCheckIn), money(stay.totalAmount)]; })); }
    if (view === 'documents') { var docs = await call('/documents?pageSize=100'); table(['Raqam', 'Turi', 'Holat', 'Sana', 'PDF'], docs.items.map(function (doc) { var links = document.createElement('span'); if (doc.status === 'ISSUED') { ['Ochish', 'Yuklab olish'].forEach(function (label, index) { var a = document.createElement('a'); a.textContent = label; a.href = '/api/documents/' + encodeURIComponent(doc.id) + '/pdf?download=' + (index === 1 ? 'true' : 'false'); if (index === 0) { a.target = '_blank'; a.rel = 'noopener'; } links.appendChild(a); }); } return [doc.number, doc.type, states[doc.status] || doc.status, date(doc.issuedAt), links]; })); }
  }
  async function workspace(session) { user = session.user; csrf = session.csrfToken; el('account').textContent = user.displayName + ' · DEMO'; el('access').hidden = true; el('login').hidden = true; el('workspace').hidden = false; el('logout').hidden = false; await load(); }
  el('login-form').addEventListener('submit', async function (event) { event.preventDefault(); var button = event.target.querySelector('button'); button.disabled = true; try { var values = new FormData(event.target); var session = await call('/auth/login', 'POST', { username: values.get('username'), password: values.get('password') }); event.target.reset(); await workspace(session); } catch (error) { showError(error); } finally { button.disabled = false; } });
  el('logout').addEventListener('click', async function () { try { await call('/auth/logout', 'POST', {}); loginScreen(); message('Demo seansi tugatildi'); } catch (error) { showError(error); } });
  document.querySelectorAll('[data-view]').forEach(function (button) { button.addEventListener('click', function () { view = button.getAttribute('data-view'); load().catch(showError); }); });
  el('refresh').addEventListener('click', function () { load().catch(showError); });
  el('guest-form').addEventListener('submit', async function (event) { event.preventDefault(); var button = event.target.querySelector('button'); button.disabled = true; try { var data = {}; new FormData(event.target).forEach(function (value, key) { data[key] = value; }); await call('/guests', 'POST', data); event.target.reset(); await load(); message('Sun’iy mehmon saqlandi'); } catch (error) { showError(error); } finally { button.disabled = false; } });
  async function initialize() {
    try { await workspace(await call('/auth/me')); }
    catch (error) {
      if (error.code === 'SESSION_REQUIRED') { loginScreen(); message(''); }
      else if (error.reauthRequired) showError(error);
      else { loginScreen(); el('login').hidden = true; el('access').hidden = false; el('access-title').textContent = 'Demo bilan ulanishni tekshiring'; el('access-message').textContent = error.message; el('reauth-link').hidden = true; }
    }
  }
  el('retry-session').addEventListener('click', initialize);
  initialize();
}());
