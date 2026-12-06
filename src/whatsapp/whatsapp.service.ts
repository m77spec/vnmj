import { Injectable, ServiceUnavailableException, BadGatewayException } from '@nestjs/common';

@Injectable()
export class WhatsAppService {
    private readonly bridgeUrl = (process.env.WHATSAPP_BRIDGE_URL || 'http://127.0.0.1:3101').replace(/\/+$/, '');
    private readonly bridgeToken = process.env.WHATSAPP_BRIDGE_TOKEN || process.env.JWT_SECRET || '';

    async status() {
        return this.request('/internal/status');
    }

    async connect() {
        return this.request('/internal/connect', { method: 'POST' });
    }

    async logout() {
        return this.request('/internal/logout', { method: 'POST' });
    }

    async chats() {
        return this.request('/internal/chats');
    }

    async messages(jid: string) {
        return this.request(`/internal/chats/${encodeURIComponent(jid)}/messages?limit=100`);
    }

    async sendMessage(chatJid: string, text: string) {
        return this.request('/internal/messages', {
            method: 'POST',
            body: JSON.stringify({ chatJid, text }),
        });
    }

    async sendMedia(input: { chatJid: string; fileBase64: string; fileName: string; mimeType: string; caption: string }) {
        return this.request('/internal/media', {
            method: 'POST',
            body: JSON.stringify(input),
        }, 60_000);
    }

    async addGroupParticipants(input: { groupJid: string; phoneNumbers: string[] }) {
        return this.request('/internal/group-participants', {
            method: 'POST',
            body: JSON.stringify(input),
        }, 30_000);
    }

    private async request(path: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<unknown> {
        if (!this.bridgeToken) {
            throw new ServiceUnavailableException('WhatsApp bridge authentication is not configured');
        }

        let response: Response;
        try {
            const headers = new Headers(init.headers);
            headers.set('Authorization', `Bearer ${this.bridgeToken}`);
            headers.set('Accept', 'application/json');
            if (init.body) headers.set('Content-Type', 'application/json');
            response = await fetch(`${this.bridgeUrl}${path}`, {
                ...init,
                signal: AbortSignal.timeout(timeoutMs),
                headers,
            });
        } catch {
            throw new ServiceUnavailableException('WhatsApp bridge is unavailable');
        }

        let body: unknown;
        try {
            body = await response.json();
        } catch {
            throw new BadGatewayException('WhatsApp bridge returned an invalid response');
        }
        if (!response.ok) {
            const message = typeof body === 'object' && body !== null && 'message' in body
                && typeof body.message === 'string'
                ? body.message
                : 'WhatsApp bridge request failed';
            if (response.status === 503) throw new ServiceUnavailableException(message);
            throw new BadGatewayException(message);
        }
        return body;
    }
}
