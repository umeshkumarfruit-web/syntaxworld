import { Global, Module } from '@nestjs/common';
import { MessageSender } from './message-sender';
import { WhatsAppSender } from './whatsapp-sender';

@Global()
@Module({ providers: [MessageSender, WhatsAppSender], exports: [MessageSender, WhatsAppSender] })
export class MessagingModule {}
