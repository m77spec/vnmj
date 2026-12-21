import {
    ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AddWhatsAppRecipientDto {
    @ApiProperty({ description: 'Label shown in the admin recipient list' })
    @IsString()
    @MinLength(1)
    @MaxLength(80)
    name!: string;

    @ApiProperty({ description: 'Recipient phone number in international format' })
    @IsString()
    @Matches(/^\+?[1-9]\d{7,14}$/)
    phoneNumber!: string;

    @ApiProperty({ description: 'Receive alerts when students submit course payment receipts' })
    @IsBoolean()
    receiptAlertsEnabled!: boolean;

    @ApiProperty({ description: 'Admin confirms this recipient agreed to receive WhatsApp messages' })
    @IsBoolean()
    @IsIn([true])
    consentConfirmed!: boolean;
}

export class UpdateWhatsAppRecipientDto {
    @ApiProperty({ required: false })
    @IsOptional()
    @IsString()
    @MinLength(1)
    @MaxLength(80)
    name?: string;

    @ApiProperty({ required: false })
    @IsOptional()
    @IsBoolean()
    receiptAlertsEnabled?: boolean;
}

export class WhatsAppAudienceQueryDto {
    @ApiProperty({ enum: ['students', 'interested'] })
    @IsString()
    @IsIn(['students', 'interested'])
    segment!: 'students' | 'interested';

    @ApiProperty({ required: false })
    @IsOptional()
    @IsString()
    @MaxLength(64)
    courseId?: string;
}

export class SendWhatsAppCampaignDto extends WhatsAppAudienceQueryDto {
    @ApiProperty({ description: 'Audience record IDs from the selected course and segment' })
    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(50)
    @ArrayUnique()
    @IsString({ each: true })
    recipientIds!: string[];

    @ApiProperty({ description: 'Message text; supports {name} and {course} placeholders' })
    @IsString()
    @MinLength(1)
    @MaxLength(4096)
    text!: string;

    @ApiProperty({ description: 'Admin confirms recipients opted in to WhatsApp messages' })
    @IsBoolean()
    @IsIn([true])
    consentConfirmed!: boolean;
}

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

export class SendWhatsAppDirectMessageDto {
    @ApiProperty({ description: 'Recipient phone number in E.164 format' })
    @IsString()
    @Matches(/^\+[1-9]\d{7,14}$/)
    phoneNumber!: string;

    @ApiProperty({ description: 'Optional recipient display name' })
    @IsOptional()
    @IsString()
    @MaxLength(80)
    displayName?: string;

    @ApiProperty({ description: 'Plain-text message' })
    @IsString()
    @MinLength(1)
    @MaxLength(4096)
    text!: string;

    @ApiProperty({ description: 'Must be true to confirm the recipient opted in to WhatsApp messages' })
    @IsBoolean()
    @IsIn([true])
    consentConfirmed!: boolean;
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
