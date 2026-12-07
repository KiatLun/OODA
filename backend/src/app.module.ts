import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { config } from './database/datasource'
import { RouterModule, Routes } from '@nestjs/core'
import { DummyModuleModule } from './dummy-module/dummy-module.module'
import { join } from 'path'
import { ServeStaticModule } from '@nestjs/serve-static'
import { Response } from 'express'

const FRONTEND_PATH = join(__dirname, '..', '..', 'frontend', 'dist')

const routes: Routes = [
  {
    path: 'api',
    children: [
      {
        path: 'dummy-module',
        module: DummyModuleModule,
      },
    ],
  },
]

@Module({
  imports: [
    RouterModule.register(routes),
    TypeOrmModule.forRootAsync({
      useFactory: () => config,
    }),
    DummyModuleModule,
    ServeStaticModule.forRoot({
      rootPath: FRONTEND_PATH,
      exclude: ['/api/(.*)'],
      serveStaticOptions: {
        maxAge: 2 * 60 * 60 * 1000,
        setHeaders: function (res: Response, path: string) {
          if (path === join(FRONTEND_PATH, 'index.html')) {
            res.setHeader('Cache-control', 'public, max-age=0')
          }
        },
      },
    }),
  ],
  // controllers: [AppController],
  // providers: [AppService],
})
export class AppModule {}
