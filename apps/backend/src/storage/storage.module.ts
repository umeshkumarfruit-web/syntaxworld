import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { FilesController } from './files.controller';
import { MediaController } from './media.controller';
import { FilesService } from './files.service';
import { LocalStorageDriver } from './local-storage.driver';
import { STORAGE_DRIVER } from './storage.driver';

@Global()
@Module({
  controllers: [FilesController, MediaController],
  providers: [
    {
      provide: STORAGE_DRIVER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new LocalStorageDriver(config.get('STORAGE_LOCAL_DIR', { infer: true })),
    },
    FilesService,
  ],
  exports: [STORAGE_DRIVER, FilesService],
})
export class StorageModule {}
