/** Branded transactional emails (Spanish, Panamá). All interpolated values are HTML-escaped. */

const PETROL = '#11333F';
const TEAL = '#1B6F5F';
const MUTED = '#56656B';
const SURFACE = '#F5F8F8';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const dateFmt = new Intl.DateTimeFormat('es-PA', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'America/Panama',
});

function layout(title: string, body: string): string {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:${SURFACE};font-family:'IBM Plex Sans',Arial,sans-serif;color:${PETROL}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};padding:32px 16px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:20px;border:1px solid #DDE7E7">
<tr><td style="background:${PETROL};border-radius:20px 20px 0 0;padding:20px 32px;color:#FFFFFF;font:700 20px/1 Arial,sans-serif;letter-spacing:-0.02em">Peopletrak</td></tr>
<tr><td style="padding:32px">${body}</td></tr>
</table>
<p style="margin:16px 0 0;font-size:12px;line-height:16px;color:${MUTED}">Planilla y RR. HH. para Panamá.</p>
</td></tr></table></body></html>`;
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td style="background:${TEAL};border-radius:12px">
<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;color:#FFFFFF;font:600 15px/20px Arial,sans-serif;text-decoration:none">${escapeHtml(label)}</a>
</td></tr></table>`;
}

const ROLE_LABELS: Record<string, string> = {
  admin_org: 'Administrador',
  rrhh: 'RR. HH. / Planilla',
  consulta: 'Consulta',
};

export interface InvitationEmailInput {
  organizationName: string;
  inviterName: string;
  role: string;
  url: string;
  expiresAt: Date | string;
}

export function invitationEmail(i: InvitationEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const role = ROLE_LABELS[i.role] ?? i.role;
  const expires = dateFmt.format(new Date(i.expiresAt));
  const subject = `${i.inviterName} te invitó a ${i.organizationName} en Peopletrak`;
  const html = layout(
    subject,
    `<h1 style="margin:0 0 12px;font:600 22px/30px Arial,sans-serif;color:${PETROL}">Únete a ${escapeHtml(i.organizationName)}</h1>
<p style="margin:0;font-size:15px;line-height:22px">${escapeHtml(i.inviterName)} te invitó a Peopletrak con el rol <strong>${escapeHtml(role)}</strong>.</p>
${button(i.url, 'Aceptar invitación')}
<p style="margin:0 0 8px;font-size:13px;line-height:18px;color:${MUTED}">La invitación vence el ${escapeHtml(expires)} y solo sirve una vez. Si no esperabas este correo, ignóralo.</p>
<p style="margin:0;font-size:12px;line-height:16px;color:${MUTED};word-break:break-all">Si el botón no funciona, copia este enlace: ${escapeHtml(i.url)}</p>`,
  );
  const text = `${subject}

Rol: ${role}
Acepta la invitación aquí: ${i.url}

Vence el ${expires} y solo sirve una vez. Si no esperabas este correo, ignóralo.
`;
  return { subject, html, text };
}
