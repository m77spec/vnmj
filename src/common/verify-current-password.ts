import { ForbiddenException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';

export async function verifyCurrentPassword(prisma: PrismaService, userId: string, password: string) {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { passwordHash: true },
    });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        throw new ForbiddenException('Current password is incorrect');
    }
}
