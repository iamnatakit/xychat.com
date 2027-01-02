import { IsEmail, IsIn, IsString, Length, MaxLength, IsOptional } from 'class-validator';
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
