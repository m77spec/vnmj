import { createInterface, emitKeypressEvents } from 'node:readline';
import { PrismaClient, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';

const email = (process.env.ADMIN_EMAIL || 'admin@laxalab.com').trim().toLowerCase();

function promptLine(question) {
    const readline = createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => {
        readline.question(question, (answer) => {
            readline.close();
            resolve(answer);
        });
    });
}

function promptHidden(question) {
    const input = process.stdin;
    if (!input.isTTY || !input.setRawMode) {
        return Promise.reject(new Error('Run this command in an interactive terminal so secrets can be entered without echo.'));
    }

    emitKeypressEvents(input);
    process.stdout.write(question);

    return new Promise((resolve, reject) => {
        let value = '';
        const finish = (error) => {
            input.removeListener('keypress', onKeypress);
            input.setRawMode(false);
            input.pause();
            process.stdout.write('\n');
            if (error) reject(error);
            else resolve(value);
        };
        const onKeypress = (sequence, key) => {
            if (key.ctrl && key.name === 'c') {
                finish(new Error('Bootstrap cancelled.'));
            } else if (key.name === 'return' || key.name === 'enter') {
                finish();
            } else if (key.name === 'backspace') {
                value = value.slice(0, -1);
            } else if (!key.ctrl && sequence && !/[\u0000-\u001f\u007f]/.test(sequence)) {
                value += sequence;
            }
        };

        input.on('keypress', onKeypress);
        input.setRawMode(true);
        input.resume();
    });
}

async function main() {
    if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL is required.');
    }
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('ADMIN_EMAIL must be a valid email address.');
    }

    console.log(`One-time provisioning for ${email}. Existing accounts will not be changed.`);
    const confirmation = await promptLine(`Type ${email} to authorize this operation: `);
    if (confirmation.trim().toLowerCase() !== email) {
        console.log('Confirmation did not match; no changes were made.');
        return;
    }

    const password = await promptHidden('Enter a new admin password (minimum 12 characters, input hidden): ');
    const passwordConfirmation = await promptHidden('Confirm the new admin password: ');
    if (password !== passwordConfirmation) {
        throw new Error('The passwords do not match.');
    }
    if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
        throw new Error('Password must be at least 12 characters and no more than 72 UTF-8 bytes.');
    }

    const prisma = new PrismaClient();
    try {
        const passwordHash = await bcrypt.hash(password, 12);
        await prisma.user.create({
            data: {
                email,
                passwordHash,
                role: Role.ADMIN,
                mustChangePassword: true,
            },
        });
        console.log(`Admin account ${email} created. Sign in, change the password, and configure two-factor authentication.`);
    } finally {
        await prisma.$disconnect();
    }
}

main().catch((error) => {
    console.error(`Admin bootstrap failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
});
