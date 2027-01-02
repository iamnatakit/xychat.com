import { IsEmail, IsIn, IsString, Length, MaxLength, IsOptional, Matches } from 'class-validator';
export class LoginDto{
 @IsEmail() @MaxLength(254) email!:string;
 @IsString() @Length(12,128) password!:string;
 @IsOptional() @IsString() @Length(6,32) mfaCode?:string;
}
export class RegisterDto extends LoginDto{
 @IsString() @Length(2,150) tenantName!:string;
 @IsIn(['starter','growth','business','enterprise']) plan!:string;
 @IsIn(['monthly','annual']) cycle!:string;
}
export class QuoteDto{
 @IsIn(['starter','growth','business','enterprise']) plan!:string;
 @IsIn(['monthly','annual']) cycle!:string;
}
export class SwitchDto{
 @IsString() @Length(1,64) tenantId!:string;
}
export class MemberDto{
 @IsEmail() @MaxLength(254) email!:string;
 @IsIn(['ADMIN','MEMBER','VIEWER']) role!:'ADMIN'|'MEMBER'|'VIEWER';
}

export class TokenDto { @IsString() @Length(64,64) token!:string }
export class EmailDto { @IsEmail() @MaxLength(254) email!:string }
export class ResetDto extends TokenDto { @IsString() @Length(12,128) password!:string }
export class MfaCodeDto { @IsString() @Length(6,32) code!:string }
export class MfaSetupDto { @IsString() @Length(12,128) password!:string }
export class ConsentDto { @IsIn(['privacy_notice','marketing']) purpose!:string; @IsIn([true,false]) granted!:boolean; @IsString() @Length(1,40) version!:string }

export class IdDto { @IsString() @Length(1,64) id!:string }

export class WorkspaceNameDto { @IsString() @Length(2,150) name!:string }
export class WorkspaceStatusDto { @IsIn(['ACTIVE','PAUSED']) status!:'ACTIVE'|'PAUSED' }
export class ProfileDto { @IsString() @Length(1,100) displayName!:string }
export class MemberRoleDto extends IdDto { @IsIn(['ADMIN','MEMBER','VIEWER']) role!:'ADMIN'|'MEMBER'|'VIEWER' }
export class MemberStatusDto extends IdDto { @IsIn(['ACTIVE','SUSPENDED','REMOVED']) status!:'ACTIVE'|'SUSPENDED'|'REMOVED' }
export class StepUpDto extends MfaSetupDto { @IsOptional() @IsString() @Length(6,32) mfaCode?:string }
export class TransferDto extends StepUpDto { @IsString() @Length(1,64) id!:string }
export class PasswordChangeDto extends StepUpDto { @IsString() @Length(12,128) newPassword!:string }
export class JoinDto extends TokenDto { @IsString() @Length(12,128) password!:string; @IsOptional() @IsString() @Length(6,32) mfaCode?:string; @IsString() @Length(1,40) version!:string; @IsIn([true]) acknowledged!:boolean }

export class TeamQueryDto { @IsOptional() @IsIn(['ACTIVE','SUSPENDED','REMOVED']) status?:'ACTIVE'|'SUSPENDED'|'REMOVED'; @IsOptional() @IsString() @Length(1,64) after?:string }

export class BillingCheckoutDto extends QuoteDto { @IsString() @Length(16,64) @Matches(/^[a-zA-Z0-9_-]+$/) idempotencyKey!:string }
export class BillingOutcomeDto extends IdDto { @IsIn(['success','failure']) outcome!:'success'|'failure' }
export class BillingHistoryDto { @IsOptional() @IsString() @Length(1,64) after?:string }
