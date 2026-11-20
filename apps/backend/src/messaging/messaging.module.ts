import { Global, Module } from '@nestjs/common';
import { MessageSender } from './message-sender';

@Global()
@Module({ providers: [MessageSender], exports: [MessageSender] })
export class MessagingModule {}
