import {
    ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsString, Matches, MaxLength, MinLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SendWhatsAppMessageDto {
    @ApiProperty({ description: 'WhatsApp chat JID returned by the inbox' })
    @IsString()
    @MaxLength(128)
    chatJid!: string;

    @ApiProperty({ description: 'Plain-text message' })
    @IsString()
    @MinLength(1)
    @MaxLength(4096)
    text!: string;
}

export class SendWhatsAppMediaDto {
    @ApiProperty({ description: 'WhatsApp chat JID returned by the inbox' })
    @IsString()
    @MaxLength(128)
    chatJid!: string;

    @ApiProperty({ description: 'Base64-encoded attachment, up to 5 MB' })
    @IsString()
    @MinLength(1)
    @MaxLength(7_000_000)
    fileBase64!: string;

    @ApiProperty({ description: 'Attachment name' })
    @IsString()
    @MaxLength(180)
    fileName!: string;

    @ApiProperty({ description: 'Allowed attachment MIME type' })
    @IsString()
    @MaxLength(100)
    mimeType!: string;

    @ApiProperty({ description: 'Optional caption' })
    @IsString()
    @MaxLength(1024)
    caption!: string;
}

export class AddWhatsAppGroupParticipantsDto {
    @ApiProperty({ description: 'Existing WhatsApp group JID returned by the inbox' })
    @IsString()
    @MaxLength(128)
    groupJid!: string;

    @ApiProperty({ description: 'International phone numbers, E.164 format' })
    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(10)
    @ArrayUnique()
    @IsString({ each: true })
    @Matches(/^\+?[1-9]\d{7,14}$/, { each: true })
    phoneNumbers!: string[];

    @ApiProperty({ description: 'Must be true to confirm every person agreed to join' })
    @IsBoolean()
    @IsIn([true])
    consentConfirmed!: boolean;
}
