const crypto = require('node:crypto');

const { dispatchWorkflow, getCooldownMinutes, sendJson } = require('./update');

// Vercel Cron sends "Authorization: Bearer <CRON_SECRET>" on every invocation.
function isAuthorized(authorization, secret) {
  if (typeof authorization !== 'string') {
    return false;
  }
  const digest = (value) => crypto.createHash('sha256').update(value, 'utf8').digest();
  return crypto.timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}

async function handler(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return sendJson(response, 405, { ok: false, message: 'この操作には対応していません。' });
  }

  const token = process.env.GITHUB_TOKEN;
  const secret = process.env.CRON_SECRET;
  if (!token || !secret) {
    console.error('GITHUB_TOKEN or CRON_SECRET is missing');
    return sendJson(response, 503, { ok: false, message: '自動更新の準備が完了していません。' });
  }
  if (!isAuthorized(request.headers.authorization, secret)) {
    return sendJson(response, 401, { ok: false, message: '認証に失敗しました。' });
  }

  try {
    // Vercel may deliver the same cron event twice; the cooldown absorbs it.
    if ((await getCooldownMinutes(token)) > 0) {
      return sendJson(response, 200, { ok: true, started: false });
    }
    await dispatchWorkflow(token);
    return sendJson(response, 202, { ok: true, started: true });
  } catch (error) {
    console.error(error.message);
    return sendJson(response, 502, { ok: false, message: '更新を開始できませんでした。' });
  }
}

module.exports = handler;
