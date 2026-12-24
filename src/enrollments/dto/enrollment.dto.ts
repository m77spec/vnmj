import { IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum ReviewDecision {
    APPROVED = 'APPROVED',
    REJECTED = 'REJECTED',
}

export class ReviewEnrollmentDto {
    @ApiProperty({ enum: ReviewDecision, description: 'Decision on the enrollment: APPROVED or REJECTED' })
    @IsEnum(ReviewDecision)
    status!: ReviewDecision;

    @ApiPropertyOptional({ description: 'Finance officer note attached to the decision' })
    @IsOptional()
    @IsString()
    @MaxLength(2000)
    notes?: string;

    @ApiProperty({ description: 'Current password of the reviewing finance user' })
    @IsString()
    @MinLength(1)
    currentPassword!: string;

    @ApiPropertyOptional({ description: 'Specific payment record being reviewed from the finance ledger' })
    @IsOptional()
    @IsString()
    paymentId?: string;
}

export class ReserveCourseDto {
    @ApiProperty({ description: 'Course id to reserve a seat in' })
    @IsString()
    courseId!: string;
}

export class AdminEnrollDto {
    @ApiProperty({ description: 'Course id to enroll the student in' })
    @IsString()
    courseId!: string;

    @ApiProperty({ description: 'Student user id to enroll' })
    @IsString()
    studentId!: string;

    @ApiPropertyOptional({ description: 'Opening (batch) id; when omitted the latest open opening is used' })
    @IsOptional()
    @IsString()
    openingId?: string;
}

export class AssignLegacyEnrollmentOpeningDto {
    @ApiProperty({ description: 'Opening (batch) to assign to an approved legacy enrollment' })
    @IsString()
    @MinLength(1)
    openingId!: string;
}