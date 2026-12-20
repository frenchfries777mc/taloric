// 전용 계정으로 로그인하기. browser 도구가 새 크롬을 띄운 직후, Worker 가 이어 붙기 전에 이 서버 안에서만 한다.
// 비밀번호는 여기서 크롬의 로그인 칸에 바로 넣고 끝이다(Worker·AI·사용자 화면에 가지 않는다). 사람처럼 칸을 채우고 누르는 것뿐이라 캡차·2단계 인증은 못 넘고, 만나면 이유만 알린다.
// page 는 Playwright 의 Page. 돌려주는 값: { ok:true } 또는 { ok:false, why:'captcha'|'otp'|'cred'|'nav'|'field'|'click'|'verify'|'failed' } (이유는 고정된 낱말뿐이고 사이트가 준 글이나 입력값은 담지 않는다)
const CAPTCHA = 'iframe[src*="captcha" i], iframe[src*="turnstile" i], iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], .g-recaptcha, .cf-turnstile, .h-captcha';

export async function loginWith(page, recipe, creds, opts = {}) {
  const L = recipe.login, ms = opts.timeout || 20000;
  const seen = async (sel) => { try { return (await page.locator(sel).count()) > 0; } catch (e) { return false; } };
  const why = async (dflt) => ((await seen(CAPTCHA)) ? 'captcha' : (L.otp && (await seen(L.otp))) ? 'otp' : dflt);
  try { await page.goto(L.url, { waitUntil: 'domcontentloaded', timeout: ms }); }
  catch (e) { return { ok: false, why: 'nav' }; }
  let stage = 'field';
  try {
    for (const st of L.steps) {
      if (st.fill) {
        const loc = page.locator(st.fill).first();
        await loc.waitFor({ state: 'visible', timeout: ms });
        if (await seen(CAPTCHA)) return { ok: false, why: 'captcha' };
        await loc.fill(String(creds[st.as] == null ? '' : creds[st.as]), { timeout: ms });
      } else if (st.click) {
        stage = 'click';
        const loc = page.locator(st.click).first();
        await loc.waitFor({ state: 'visible', timeout: ms });
        await loc.click({ timeout: ms });
      } else if (st.press) await page.keyboard.press(st.press);
    }
    stage = 'verify';
    if (L.ok.eval && L.bad) {   // 로그인 창이 「아이디나 비밀번호가 틀렸다」고 답하면 끝까지 기다리지 않고 바로 알린다
      await page.waitForFunction('(' + L.ok.eval + ')||(' + L.bad + ')', null, { timeout: ms });
      let good = false; try { good = await page.evaluate(L.ok.eval); } catch (e) { good = false; }
      return good ? { ok: true } : { ok: false, why: (await seen(CAPTCHA)) ? 'captcha' : (L.otp && (await seen(L.otp))) ? 'otp' : 'cred' };
    }
    if (L.ok.eval) await page.waitForFunction(L.ok.eval, null, { timeout: ms });
    else await page.locator(L.ok.gone).first().waitFor({ state: 'detached', timeout: ms });
    return { ok: true };
  } catch (e) { return { ok: false, why: await why(stage) }; }
}
