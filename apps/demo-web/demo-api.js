(function (root) {
  'use strict';
  function problem(code, text, response, reauth) {
    var error = new Error(text); error.code = code; error.status = response ? response.status : 0;
    error.reauthRequired = Boolean(reauth); return error;
  }
  function createClient(options) {
    options = options || {};
    var ngrok = options.provider === 'ngrok';
    return async function (path, method, data) {
      method = method || 'GET';
      var headers = { 'content-type': 'application/json' };
      var csrf = options.csrf ? options.csrf() : '';
      if (method !== 'GET' && csrf) headers['x-csrf-token'] = csrf;
      var response;
      try {
        response = await (options.fetch || root.fetch)('/api' + path, { method: method, credentials: 'same-origin', redirect: 'manual', cache: 'no-store', headers: headers, body: data === undefined ? undefined : JSON.stringify(data) });
      } catch (ignored) {
        void ignored;
        throw problem('NETWORK_UNAVAILABLE', 'Demo bilan aloqa uzildi. Internet va tunnel holatini tekshiring, keyin qayta urinib ko‘ring.');
      }
      if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        if (ngrok) throw problem('REMOTE_REAUTH', 'Demo manzilini qayta ochib tashqi kirishni tasdiqlang, keyin hisobingizga kiring.', response, true);
        throw problem('CLOUDFLARE_REAUTH', 'Cloudflare email tasdig‘i kerak. Email orqali qayta tasdiqlang, so‘ng demo hisobiga kiring.', response, true);
      }
      var type = (response.headers.get('content-type') || '').toLowerCase();
      var json = /\bapplication\/(?:[a-z0-9.+-]+\+)?json\b/.test(type);
      var gateway = response.headers.get('x-hotelos-demo-gateway') === '1';
      if (!json) {
        if (ngrok && !gateway && response.status === 401) throw problem('REMOTE_REAUTH', 'Tashqi kirish login va parolini tasdiqlang. Demo manzilini qayta oching.', response, true);
        if (ngrok && !gateway && response.status === 403) throw problem('REMOTE_UNAVAILABLE', 'Tashqi xizmat kirishni rad etdi yoki bepul foydalanish limitiga yetildi. Administratorga murojaat qiling.', response);
        if (!gateway && (response.status === 401 || response.status === 403)) {
          throw problem(response.status === 403 ? 'CLOUDFLARE_DENIED' : 'CLOUDFLARE_REAUTH', response.status === 403
            ? 'Cloudflare kirishni rad etdi. Ruxsat etilgan email bilan qayta tasdiqlang.'
            : 'Cloudflare email seansi tugagan yoki tasdiqlanmagan. Email orqali qayta tasdiqlang.', response, true);
        }
        if (response.status === 429) throw problem('RATE_LIMITED', 'Juda ko‘p urinish bo‘ldi. Biroz kutib, qayta urinib ko‘ring.', response);
        if (response.status >= 500) throw problem('SERVICE_UNAVAILABLE', 'Demo xizmati vaqtincha mavjud emas. Birozdan keyin qayta urinib ko‘ring.', response);
        if (!gateway && response.ok && type.indexOf('text/html') !== -1) throw problem(ngrok ? 'REMOTE_REAUTH' : 'CLOUDFLARE_REAUTH', ngrok ? 'Demo manzilini qayta ochib tashqi xizmatning kirish sahifasini tekshiring.' : 'Email tasdiqlash sahifasi qaytdi. Email orqali qayta tasdiqlang.', response, true);
        throw problem('INVALID_RESPONSE', 'Demo xizmati kutilmagan javob qaytardi. Sahifani yangilang yoki administratorga murojaat qiling.', response);
      }
      var body;
      try { body = await response.json(); }
      catch (ignored) { void ignored; throw problem('INVALID_RESPONSE', 'Demo javobini o‘qib bo‘lmadi. Sahifani yangilang yoki administratorga murojaat qiling.', response); }
      if (!response.ok) {
        var text = body && typeof body.message === 'string' ? body.message : 'So‘rov bajarilmadi. Qayta urinib ko‘ring.';
        if (response.status === 429) text = 'Juda ko‘p urinish bo‘ldi. Biroz kutib, qayta urinib ko‘ring.';
        throw problem(response.status === 401 && path !== '/auth/login' ? 'SESSION_REQUIRED' : 'API_REJECTED', text, response);
      }
      return body;
    };
  }
  root.HotelOSDemoApi = { createClient: createClient };
}(window));
