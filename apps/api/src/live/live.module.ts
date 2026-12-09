import { Global, Module } from '@nestjs/common';
import { AuthCoreModule } from '../auth/auth-core.module';
import { DirectoryService } from './directory.service';
import { LiveService } from './live.service';
import { WsHub } from './ws.hub';

@Global()
@Module({ imports: [AuthCoreModule], providers: [LiveService, WsHub, DirectoryService], exports: [LiveService, WsHub, DirectoryService] })
export class LiveModule {}
