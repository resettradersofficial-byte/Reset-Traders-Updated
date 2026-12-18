// Opening-day welcome email for every Your Personal Reset buyer. Approved by the owner on 18 December 2026.
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
const COURSE = "https://www.resettraders.com/course/";
export const firstName = (n) => { const f = String(n || "").trim().split(/\s+/)[0] || ""; return f.length > 1 && f.length <= 24 && !/[@\d]/.test(f) ? f[0].toUpperCase() + f.slice(1) : ""; };
export const subject = "Your Personal Reset is open";
const preheader = "Log in, watch one short video, and find out which hijack does the clicking.";
const STEPS = [
  ["Watch the first video.", "It takes 7 minutes and opens when you log in. If the course asks for your hijack first, press \"Not sure yet, decide later\"."],
  ["Take the Tilt Profile.", "12 questions, about 3 minutes, in the Pre-course. Your highest score is your main hijack. Press the button under your result and you'll get the drills made for it."],
  ["Open your last 20 trades.", "Mark each one: did you follow your rules, yes or no? Then count how many times you sized up right after a loss. Keep that number. It's your Day 1."],
];
export function buildWelcome({ name }) {
  const f = firstName(name), hi = f ? `Hi ${f},` : "Hi,";
  const P = "margin:0 0 16px;font:16px/1.6 Inter,Arial,sans-serif;color:#1d2347;", H = "margin:28px 0 10px;font:700 13px/1.3 Poppins,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#c94700;", A = "color:#c94700;font-weight:600;";
  const steps = STEPS.map(([b, t], i) => `
            <tr>
              <td valign="top" style="padding:0 14px 16px 0;width:34px;"><div style="width:34px;height:34px;border-radius:17px;background:#FA5901;color:#ffffff;font:800 16px/34px Poppins,Arial,sans-serif;text-align:center;">${i + 1}</div></td>
              <td valign="top" style="padding:4px 0 16px;font:16px/1.6 Inter,Arial,sans-serif;color:#1d2347;"><b>${esc(b)}</b> ${esc(t)}</td>
            </tr>`).join("");
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#efe6d3;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efe6d3;">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
        <tr><td style="background:#0a0c1c;border-radius:12px 12px 0 0;padding:20px 24px;">
          <span style="font:800 15px/1 Poppins,Arial,sans-serif;color:#ffffff;">Reset Traders</span>
          <span style="font:600 13px/1 Inter,Arial,sans-serif;color:#a1a9c8;"> · Your Personal Reset</span>
        </td></tr>
        <tr><td style="background:#ffffff;border-radius:0 0 12px 12px;padding:28px 24px 24px;border-top:4px solid #FA5901;">
          <p style="margin:0 0 18px;font:800 27px/1.2 Poppins,Arial,sans-serif;letter-spacing:-.02em;color:#0a0c1c;">The course is open.<br>Your seat is ready.</p>
          <p style="${P}">${esc(hi)}</p>
          <p style="${P}">Log in with this email address and the password you created at checkout.</p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr><td style="background:#FA5901;border-radius:10px;"><a href="${COURSE}" style="display:inline-block;padding:15px 28px;font:700 17px/1.2 Poppins,Arial,sans-serif;color:#0a0c1c;text-decoration:none;">Open my course</a></td></tr></table>
          <p style="margin:0 0 16px;font:14px/1.6 Inter,Arial,sans-serif;color:#5d6484;">Forgot the password? Type your email on the login page, then press "Forgot password?".</p>

          <p style="${H}">Do these three things today</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${steps}
          </table>

          <p style="${H}">After today</p>
          <p style="${P}">One module a week, 20 to 30 minutes a day. Every module ends with a proof: something real you did, not something you read. Tick the proofs and the next module opens. Trade at minimum size while you learn.</p>
          <p style="${P}">There's a workbook too. Press "Workbook" at the top of the course and print it once.</p>

          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;"><tr><td style="padding:16px 18px;background:#efe6d3;border-left:4px solid #FA5901;border-radius:0 8px 8px 0;font:16px/1.6 Inter,Arial,sans-serif;color:#1d2347;"><b>Tilting right now?</b> Don't start at the beginning. Go straight to the <a href="${COURSE}#h94" style="${A}">Crisis Field Guide</a>. It's always open.</td></tr></table>

          <p style="${P}">Can't get in, or something looks wrong? Reply to this email.</p>
          <p style="margin:0;font:700 22px/1.3 Kalam,'Segoe Print','Bradley Hand',cursive;color:#1d2347;">Leo</p>
          <p style="margin:4px 0 24px;font:14px/1.5 Inter,Arial,sans-serif;color:#5d6484;">with Omkar, Founder<br>Reset Traders</p>
          <p style="margin:0;padding-top:16px;border-top:1px solid #e6e1d6;font:12px/1.5 Inter,Arial,sans-serif;color:#6f7590;">You're getting this because you bought a seat in Your Personal Reset. Educational content, not financial advice. Trading involves risk.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  return { subject, html };
}
