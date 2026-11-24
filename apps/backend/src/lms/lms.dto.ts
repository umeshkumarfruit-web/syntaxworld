import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  registerDecorator,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

/**
 * English-only content rule (Phase 8): text in Indic scripts (Devanagari etc.) is rejected with a
 * clear validation error so the author corrects it. Nothing is ever auto-translated.
 */
export const NON_ENGLISH_RE = /[ऀ-෿]/;
export function IsEnglishText(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isEnglishText',
      target: object.constructor,
      propertyName,
      options: { message: `${propertyName} must be written in English`, ...options },
      validator: {
        validate: (v: unknown) =>
          v === undefined || v === null || (typeof v === 'string' && !NON_ENGLISH_RE.test(v)),
      },
    });
}

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const MARKS = { maxDecimalPlaces: 2 } as const;

export const LESSON_TYPES = ['video', 'pdf', 'text', 'link'] as const;
export const MATERIAL_KINDS = ['video', 'pdf', 'note', 'link'] as const;
export const QUESTION_TYPES = [
  'mcq_single',
  'mcq_multi',
  'true_false',
  'short_answer',
  'long_answer',
] as const;
export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export const ASSESSMENT_KINDS = ['test', 'quiz'] as const;

// ---------------- Courses (LMS fields, Super Admin) ----------------

export class CompletionRulesDto {
  @ApiPropertyOptional({ minimum: 0, maximum: 100, default: 100 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  minLessonPercent?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  requiredAssessmentIds?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  requiredAssignmentIds?: string[];

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @IsNumber(MARKS)
  @Min(0)
  @Max(100)
  minScorePercent?: number;
}

export class UpdateCourseLmsDto {
  @ApiPropertyOptional({ enum: ['beginner', 'intermediate', 'advanced'] })
  @IsOptional()
  @IsIn(['beginner', 'intermediate', 'advanced'])
  level?: 'beginner' | 'intermediate' | 'advanced';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @IsEnglishText()
  objectives?: string;

  @ApiPropertyOptional({ type: CompletionRulesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CompletionRulesDto)
  completionRules?: CompletionRulesDto;
}

// ---------------- Modules & lessons ----------------

export class CreateModuleDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @IsEnglishText()
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @IsEnglishText()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @IsEnglishText()
  objectives?: string;

  @ApiPropertyOptional({
    description: 'Batch-specific module. Omit = course-wide (Super Admin only).',
  })
  @IsOptional()
  @IsUUID()
  batchId?: string;
}

export class UpdateModuleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @IsEnglishText()
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @IsEnglishText()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @IsEnglishText()
  objectives?: string;
}

export class OrderDto {
  @ApiProperty({ type: [String], description: 'All ids in the new order' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  ids: string[];
}

export class LessonBaseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @IsEnglishText()
  description?: string;

  @ApiPropertyOptional({ description: 'Text lesson content' })
  @IsOptional()
  @IsString()
  @MaxLength(50_000)
  @IsEnglishText()
  body?: string;

  @ApiPropertyOptional({ description: 'Uploaded file (MP4 for video, PDF for pdf lessons)' })
  @IsOptional()
  @IsUUID()
  fileId?: string;

  @ApiPropertyOptional({ description: 'https link (link lessons, or hosted video)' })
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  externalUrl?: string;

  @ApiPropertyOptional({ description: 'Video length in seconds' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(36_000)
  durationSec?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  estimatedMin?: number;
}

export class CreateLessonDto extends LessonBaseDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title: string;

  @ApiProperty({ enum: LESSON_TYPES })
  @IsIn(LESSON_TYPES)
  lessonType: (typeof LESSON_TYPES)[number];

  @ApiPropertyOptional({ description: 'Batch-specific lesson. Omit = same scope as the module.' })
  @IsOptional()
  @IsUUID()
  batchId?: string;
}

export class UpdateLessonDto extends LessonBaseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title?: string;
}

export class OutlineQueryDto {
  @ApiPropertyOptional({ description: 'Only course-wide + this batch' })
  @IsOptional()
  @IsUUID()
  batchId?: string;
}

export class LessonProgressDto {
  @ApiPropertyOptional({ description: 'Current video position (resume)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(36_000)
  positionSec?: number;

  @ApiPropertyOptional({ description: 'Total seconds watched so far' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(36_000)
  watchedSec?: number;

  @ApiPropertyOptional({
    description: 'Mark complete (videos need 90% watched when length is known)',
  })
  @IsOptional()
  @IsBoolean()
  completed?: boolean;
}

// ---------------- Materials ----------------

export class MaterialListQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() courseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() moduleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() lessonId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() batchId?: string;
  @ApiPropertyOptional({ enum: MATERIAL_KINDS }) @IsOptional() @IsIn(MATERIAL_KINDS) kind?: string;
}

export class CreateMaterialDto {
  @ApiProperty() @IsUUID() courseId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() moduleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() lessonId?: string;
  @ApiPropertyOptional({ description: 'Omit = course-wide (Super Admin only)' })
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiProperty({ enum: MATERIAL_KINDS })
  @IsIn(MATERIAL_KINDS)
  kind: (typeof MATERIAL_KINDS)[number];

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @IsEnglishText()
  description?: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID() fileId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  externalUrl?: string;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(36_000) durationSec?: number;
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() downloadable?: boolean;
}

export class UpdateMaterialDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  @IsEnglishText()
  description?: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID() moduleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() lessonId?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() downloadable?: boolean;
}

// ---------------- Question bank ----------------

export class OptionDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  @IsEnglishText()
  body: string;

  @ApiProperty()
  @IsBoolean()
  isCorrect: boolean;
}

export class QuestionBodyDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() moduleId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  @IsEnglishText()
  topic?: string;

  @ApiPropertyOptional({ enum: DIFFICULTIES })
  @IsOptional()
  @IsIn(DIFFICULTIES)
  difficulty?: (typeof DIFFICULTIES)[number];

  @ApiPropertyOptional({ type: [OptionDto], description: 'MCQ / true-false options' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => OptionDto)
  options?: OptionDto[];

  @ApiPropertyOptional({ description: 'Model answer for short/long answers (staff only)' })
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  @IsEnglishText()
  answerKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  @IsEnglishText()
  explanation?: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber(MARKS)
  @Min(0)
  @Max(100)
  negativeMarks?: number;
}

export class CreateQuestionDto extends QuestionBodyDto {
  @ApiProperty() @IsUUID() courseId: string;

  @ApiPropertyOptional({
    description: 'Owner branch. Omit = course-wide (Super Admin) or your only branch.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiProperty({ enum: QUESTION_TYPES })
  @IsIn(QUESTION_TYPES)
  qtype: (typeof QUESTION_TYPES)[number];

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(5000)
  @IsEnglishText()
  body: string;

  @ApiProperty({ example: 1 })
  @IsNumber(MARKS)
  @Min(0.25)
  @Max(100)
  marks: number;
}

export class UpdateQuestionDto extends QuestionBodyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(5000)
  @IsEnglishText()
  body?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber(MARKS)
  @Min(0.25)
  @Max(100)
  marks?: number;
}

export class QuestionListQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() courseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() moduleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) topic?: string;
  @ApiPropertyOptional({ enum: QUESTION_TYPES }) @IsOptional() @IsIn(QUESTION_TYPES) qtype?: string;
  @ApiPropertyOptional({ enum: DIFFICULTIES })
  @IsOptional()
  @IsIn(DIFFICULTIES)
  difficulty?: string;
  @ApiPropertyOptional({ enum: ['active', 'archived'] })
  @IsOptional()
  @IsIn(['active', 'archived'])
  status?: 'active' | 'archived';
}

// ---------------- Tests & quizzes ----------------

export class AssessmentSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  @IsEnglishText()
  instructions?: string;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(600) durationMin?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber(MARKS) @Min(0) passMarks?: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString() opensAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() closesAt?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @IsInt() @Min(1) @Max(50) maxAttempts?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() shuffle?: boolean;
  @ApiPropertyOptional({
    description: 'Results hidden until this time (null = right after submit)',
  })
  @IsOptional()
  @IsDateString()
  showResultsAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() showAnswers?: boolean;
  @ApiPropertyOptional({ description: 'Quiz only' })
  @IsOptional()
  @IsBoolean()
  immediateFeedback?: boolean;
}

export class CreateAssessmentDto extends AssessmentSettingsDto {
  @ApiProperty({ enum: ASSESSMENT_KINDS }) @IsIn(ASSESSMENT_KINDS) kind: 'test' | 'quiz';
  @ApiProperty() @IsUUID() courseId: string;
  @ApiPropertyOptional({ description: 'Omit = course-wide (Super Admin only)' })
  @IsOptional()
  @IsUUID()
  batchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() moduleId?: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title: string;
}

export class UpdateAssessmentDto extends AssessmentSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title?: string;
}

export class AssessmentQuestionItemDto {
  @ApiProperty() @IsUUID() questionId: string;
  @ApiPropertyOptional({ description: 'Override marks (default = question marks)' })
  @IsOptional()
  @IsNumber(MARKS)
  @Min(0.25)
  @Max(100)
  marks?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber(MARKS) @Min(0) @Max(100) negativeMarks?: number;
}

export class SetAssessmentQuestionsDto {
  @ApiProperty({ type: [AssessmentQuestionItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AssessmentQuestionItemDto)
  items: AssessmentQuestionItemDto[];
}

export class AssessmentListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ASSESSMENT_KINDS })
  @IsOptional()
  @IsIn(ASSESSMENT_KINDS)
  kind?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() courseId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() batchId?: string;
  @ApiPropertyOptional({ enum: ['draft', 'published', 'closed', 'archived'] })
  @IsOptional()
  @IsIn(['draft', 'published', 'closed', 'archived'])
  status?: 'draft' | 'published' | 'closed' | 'archived';
}

export class StudentAssessmentQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ASSESSMENT_KINDS })
  @IsOptional()
  @IsIn(ASSESSMENT_KINDS)
  kind?: string;
  @ApiPropertyOptional({ enum: ['upcoming', 'active', 'completed'] })
  @IsOptional()
  @IsIn(['upcoming', 'active', 'completed'])
  bucket?: 'upcoming' | 'active' | 'completed';
  @ApiPropertyOptional() @IsOptional() @IsUUID() courseId?: string;
}

export class SaveAnswerDto {
  @ApiProperty() @IsUUID() questionId: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsUUID('all', { each: true })
  selectedOptionIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  answerText?: string;
}

export class GradeAnswerItemDto {
  @ApiProperty() @IsUUID() questionId: string;
  @ApiProperty() @IsNumber(MARKS) @Min(0) marksAwarded: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @IsEnglishText()
  feedback?: string;
}

export class GradeAttemptDto {
  @ApiProperty({ type: [GradeAnswerItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GradeAnswerItemDto)
  answers: GradeAnswerItemDto[];
}

// ---------------- Assignments ----------------

export class AssignmentBodyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10_000)
  @IsEnglishText()
  instructions?: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID() moduleId?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowResubmit?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowLate?: boolean;

  @ApiPropertyOptional({ type: [String], description: 'Reference files (uploaded by you)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  attachmentFileIds?: string[];
}

export class CreateAssignmentDto extends AssignmentBodyDto {
  @ApiProperty() @IsUUID() batchId: string;
  @ApiProperty() @IsUUID() courseId: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title: string;

  @ApiProperty() @IsDateString() dueAt: string;
  @ApiProperty() @IsNumber(MARKS) @Min(1) @Max(1000) maxMarks: number;
}

export class UpdateAssignmentDto extends AssignmentBodyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title?: string;

  @ApiPropertyOptional() @IsOptional() @IsDateString() dueAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsNumber(MARKS) @Min(1) @Max(1000) maxMarks?: number;
}

export class AssignmentListQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() batchId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() courseId?: string;
  @ApiPropertyOptional({ enum: ['draft', 'published'] })
  @IsOptional()
  @IsIn(['draft', 'published'])
  status?: 'draft' | 'published';
}

export class StudentAssignmentQueryDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() courseId?: string;
  @ApiPropertyOptional({ enum: ['pending', 'submitted', 'reviewed'] })
  @IsOptional()
  @IsIn(['pending', 'submitted', 'reviewed'])
  filter?: 'pending' | 'submitted' | 'reviewed';
}

export class SubmitAssignmentDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  fileIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20_000)
  answerText?: string;
}

export class GradeSubmissionDto {
  @ApiProperty() @IsNumber(MARKS) @Min(0) marks: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @IsEnglishText()
  feedback?: string;
}

export class ReturnSubmissionDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(1000)
  @IsEnglishText()
  feedback: string;
}

// ---------------- Progress, certificates, reports ----------------

export class StudentProgressQueryDto extends PageQueryDto {
  @ApiProperty() @IsUUID() courseId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() batchId?: string;
}

export class ReportQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
}

export class IssueCertificateDto {
  @ApiProperty() @IsUUID() completionId: string;
}

// ================= Lectures (batch class + recording) =================

export class LectureListQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() batchId?: string;
}

export class CreateLectureDto {
  @ApiProperty() @IsUUID() batchId: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title: string;

  @ApiProperty({ description: 'ISO date-time' }) @IsDateString() scheduledAt: string;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(5) @Max(600) durationMin?: number;
}

export class UpdateLectureDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  @IsEnglishText()
  title?: string;

  @ApiPropertyOptional() @IsOptional() @IsDateString() scheduledAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(5) @Max(600) durationMin?: number;
}

/** Recording: uploaded MP4 (fileId) ya https video link. Students ko video material ban kar dikhti hai. */
export class LectureRecordingDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() fileId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  externalUrl?: string;

  @ApiPropertyOptional({ description: 'Needed only when the batch has more than one course' })
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(36_000) durationSec?: number;
}
