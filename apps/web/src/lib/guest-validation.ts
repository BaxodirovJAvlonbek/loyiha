import { z } from 'zod';
export const guestRegistrationSchema = z.object({ firstName: z.string().trim().min(1, 'Ismni kiriting').max(100, 'Ism 100 belgidan oshmasin'), lastName: z.string().trim().min(1, 'Familiyani kiriting').max(100, 'Familiya 100 belgidan oshmasin'),
  middleName: z.string().trim().max(100, 'Otasining ismi 100 belgidan oshmasin'), passportSeries: z.string().trim().min(1, 'Pasport seriyasini kiriting').max(20, 'Seriya 20 belgidan oshmasin'), passportNumber: z.string().trim().min(1, 'Pasport raqamini kiriting').max(30, 'Raqam 30 belgidan oshmasin'),
  nationality: z.string().trim().min(1, 'Fuqarolikni kiriting').max(100, 'Fuqarolik 100 belgidan oshmasin'), phone: z.string().trim().max(30, 'Telefon 30 belgidan oshmasin') });
