import DOMPurify from 'dompurify';
import { useSettingStore } from '@/store/setting.js';
import { toOssDomain } from './convert.js';
import { fileToBase64 } from './file-utils.js';

export async function readAttachment(emailId, attId, adminView, signal) {
    const scope = adminView ? 'allEmail' : 'email';
    const params = new URLSearchParams({ emailId, attId });
    const response = await fetch(`${import.meta.env.VITE_BASE_URL}/${scope}/attachment?${params}`, {
        headers: { Authorization: localStorage.getItem('token') || '' },
        redirect: 'error',
        cache: 'no-store',
        signal
    });
    if (!response.ok || response.headers.get('X-Smail-Attachment') !== '1') {
        throw new Error('Attachment unavailable');
    }
    return response.blob();
}

function imageReference(src) {
    const domain = toOssDomain(useSettingStore().settings.r2Domain);
    const bases = ['{{domain}}', '/api/oss/', '/', '', location.origin + '/', location.origin + '/api/oss/'];
    if (domain) bases.push(domain + '/', domain + '/api/oss/');
    for (const base of bases) {
        if (src.startsWith(base + 'attachments/')) return src.slice(base.length);
    }
    return null;
}

// Remove private URLs while nodes are still detached. Authentication is sent
// only to the fixed API endpoint, never to a URL supplied by message HTML.
export function hydrateImages(root, email, adminView, makeUrl, signal) {
    const loads = new Map();
    const updates = [];
    for (const img of root.querySelectorAll('img[src]')) {
        const src = img.getAttribute('src');
        const key = imageReference(src);
        const cid = src.startsWith('cid:') && src.slice(4);
        if (!key && !cid) continue;
        img.removeAttribute('src');
        img.removeAttribute('srcset');
        const row = (email.attList || []).find(att => key ? att.key === key : att.contentId?.replace(/^<|>$/g, '') === cid);
        if (!row) continue;
        if (!loads.has(row.attId)) {
            loads.set(row.attId, readAttachment(email.emailId, row.attId, adminView, signal).then(makeUrl));
        }
        updates.push(loads.get(row.attId).then(url => {
            if (!signal?.aborted) img.src = url;
        }));
    }
    return Promise.all(updates);
}

export async function composeContent(email, adminView, signal) {
    if (!email.content) return '';
    const template = document.createElement('template');
    template.innerHTML = DOMPurify.sanitize(email.content);
    await hydrateImages(template.content, email, adminView, blob => fileToBase64(blob, true), signal);
    return template.innerHTML;
}
