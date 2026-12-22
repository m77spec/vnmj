import {
    ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Matches, MaxLength, Min, Max, MinLength, ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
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

export class WhatsAppManualRecipientDto {
    @ApiProperty({ description: 'Recipient phone number in E.164 format' })
    @IsString()
    @Matches(/^\+?[1-9]\d{7,14}$/)
    phoneNumber!: string;

    @ApiProperty({ required: false, description: 'Recipient name used by {name}' })
    @IsOptional()
    @IsString()
    @MaxLength(80)
    name?: string;

    @ApiProperty({ required: false, description: 'Course name used by {course}' })
    @IsOptional()
    @IsString()
    @MaxLength(120)
    course?: string;
}

export class SendWhatsAppCampaignDto extends WhatsAppAudienceQueryDto {
    @ApiProperty({ required: false, description: 'Audience record IDs from the selected course and segment' })
    @IsOptional()
    @IsArray()
    @ArrayMaxSize(50)
    @ArrayUnique()
    @IsString({ each: true })
    recipientIds?: string[];

    @ApiProperty({ required: false, description: 'One-off recipients entered by the administrator' })
    @IsOptional()
    @IsArray()
    @ArrayMaxSize(100)
    @ValidateNested({ each: true })
    @Type(() => WhatsAppManualRecipientDto)
    manualRecipients?: WhatsAppManualRecipientDto[];

    @ApiProperty({ description: 'Seconds to wait between deliveries', minimum: 5, maximum: 3600, default: 30 })
    @IsOptional()
    @IsNumber()
    @Min(5)
    @Max(3600)
    delaySeconds?: number;

    @ApiProperty({ description: 'Message text; supports {name}, {course}, and {phone} placeholders' })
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
