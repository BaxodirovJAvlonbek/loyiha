import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

@Catch()
export class ApiErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof HttpException) {
      const body = error.getResponse();
      return response.status(error.getStatus()).json(typeof body === 'string' ? { message: body } : body);
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (['P2002', 'P2003', 'P2004', 'P2034', 'P2010'].includes(error.code)) {
        return response.status(409).json({ message: 'Maʼlumotlar to‘qnashuvi. Yangilab, qayta urinib ko‘ring' });
      }
      if (error.code === 'P2025') return response.status(404).json({ message: 'Maʼlumot topilmadi' });
    }
    // Never return database errors, connection strings, request bodies or passport data.
    return response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ message: 'Xizmatda xatolik. Qayta urinib ko‘ring' });
  }
}
