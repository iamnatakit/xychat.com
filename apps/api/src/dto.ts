import { IsEmail, IsIn, IsString, Length, MaxLength, IsOptional } from 'class-validator';
export class LoginDto{
 @IsEmail() @MaxLength(254) email!:string;
 @IsString() @Length(12,128) password!:string;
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
