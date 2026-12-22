# WhatsApp linked-device bridge

The backend Docker image builds and runs this Go service beside the NestJS API.
It binds only to `127.0.0.1:3101`; the browser never connects to it directly.
The admin API proxies requests after checking the administrator's JWT and
`whatsapp:manage` permission.

Open **Admin → WhatsApp** to scan the QR code using WhatsApp's **Linked devices**
screen. The linked device reconnects after service restarts when the host keeps
the `uploads/private/whatsapp` directory on persistent storage.

The device session database is private to the service directory. Message bodies
are encrypted at rest using a key derived from `JWT_SECRET` and retained for up
to six months. Keep `JWT_SECRET` stable; rotating it makes previously stored
message bodies unreadable. A custom `WHATSAPP_BRIDGE_TOKEN` may be set, but the
same value must be available to both processes in the container.

This uses an unofficial WhatsApp Web linked-device implementation, not the
WhatsApp Business API. It supports pairing, reconnecting, recent conversations, text, starting
one-to-one chats with a verified WhatsApp number after the administrator confirms recipient opt-in, and sending
images, MP4 video, audio, PDF, and text files to chats already seen by the
linked device. Administrators can send a text message to up to 10 existing
one-to-one conversations at a time after confirming recipient consent; the
messages are sent sequentially. They can also add up to 10 consenting phone
numbers to a known group, subject to WhatsApp group-admin and recipient privacy
settings. Incoming media is represented by a message label. Media history,
voice/video calls, and automatic messaging are not implemented. Use at your own
risk and follow WhatsApp's terms.
