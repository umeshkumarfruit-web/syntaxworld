import { Global, HttpStatus, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError } from '../common/api-error';
import type { Env } from '../config/env';
import { FilesController } from './files.controller';
import { MediaController } from './media.controller';
import { FilesService } from './files.service';
import { BlobClient } from './blob.client';
import { PrismaService } from '../database/prisma.service';
import { DbStorageDriver } from './db-storage.driver';
import { LocalStorageDriver } from './local-storage.driver';
import { S3StorageDriver } from './s3-storage.driver';
import { STORAGE_DRIVER } from './storage.driver';
import { UploadGuard } from './upload-guard';
import { VirusScanner } from './virus-scanner';

@Global()
@Module({
  controllers: [FilesController, MediaController],
  providers: [
    {
      provide: STORAGE_DRIVER,
      inject: [ConfigService, PrismaService],
      useFactory: (config: ConfigService<Env, true>, prisma: PrismaService) => {
        if (config.get('STORAGE_DRIVER', { infer: true }) === 'db')
          return new DbStorageDriver(prisma);
        if (config.get('STORAGE_DRIVER', { infer: true }) === 's3') {
          const endpoint = config.get('S3_ENDPOINT', { infer: true });
          const bucket = config.get('S3_BUCKET', { infer: true });
          const accessKeyId = config.get('S3_ACCESS_KEY_ID', { infer: true });
          const secretAccessKey = config.get('S3_SECRET_ACCESS_KEY', { infer: true });
          if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
            throw new Error(
              'STORAGE_DRIVER=s3 needs S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY',
            );
          }
          return new S3StorageDriver({
            endpoint,
            bucket,
            accessKeyId,
            secretAccessKey,
            region: config.get('S3_REGION', { infer: true }),
            forcePathStyle: config.get('S3_FORCE_PATH_STYLE', { infer: true }),
          });
        }
        const local = new LocalStorageDriver(config.get('STORAGE_LOCAL_DIR', { infer: true }));
        // Vercel (serverless) ki disk temporary hai: wahan local driver par likhi file thodi der
        // mein gayab ho jaati hai. Chupchaap data khone ke bajaye upload saaf mana karo.
        if (process.env.VERCEL) {
          new Logger('Storage').error(
            'STORAGE_DRIVER=local on Vercel: uploads are refused. Set STORAGE_DRIVER=db (files in PostgreSQL) or STORAGE_DRIVER=s3 + S3_*.',
          );
          local.put = () =>
            Promise.reject(
              new ApiError(
                HttpStatus.SERVICE_UNAVAILABLE,
                'STORAGE_NOT_CONFIGURED',
                'File storage is not set up yet, so files cannot be saved. Please contact the Super Admin.',
              ),
            );
        }
        return local;
      },
    },
    FilesService,
    BlobClient,
    UploadGuard,
    VirusScanner,
  ],
  exports: [STORAGE_DRIVER, FilesService, BlobClient],
})
export class StorageModule {}
