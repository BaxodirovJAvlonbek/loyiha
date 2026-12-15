# HotelOS DEMO — ishga tushirish

**ngrok muqobili:** alohida SETUP/START/STOP/STATUS-HOTELOS-DEMO-NGROK.bat skriptlari tayyorlandi, ammo Store litsenziyasi va bepul hisob hali tasdiqlanmagan. Yangi ishlaydigan URL va haqiqiy masofaviy login hali tasdiqlanmagan. [Natijalar va keyingi qadamlar](../NGROK-INTEGRATION-REPORT.md).

Bu muhit **faqat sun’iy ma’lumotlar** uchun. Production localhost/Tailscale manzillari, bazasi va ishga tushirish yorliqlari alohida qoladi.

**2026-12-15 holati:** haqiqiy HTTPS sinovida Cloudflare tasdig‘idan keyingi cookie va `identity_exp` atigi **8 soniya** amal qilgani o‘lchandi. Shu muddatda demo login, 22 xona, qayta yuklash va logout ishladi, ammo uzoqroq foydalanish yana email tasdig‘iga qaytadi. Bu himoyani o‘chirib tuzatilmagan; odatiy namoyish uchun tayyor deb hisoblamang. [Tasdiqlangan sabab va natijalar](../CLOUDFLARE-INTEGRATION-REPORT.md), [Cloudflare ochiq nosozligi](https://github.com/cloudflare/cloudflared/issues/1752). Joriy URL har doim `URL.txt` dan olinadi; hisobotdagi eski URL’lar tarixiy.

1. **Windows 11 asosiy kompyuterda** `D:\bmi\loyiha\START-HOTELOS-DEMO.bat` faylini ikki marta bosing. Windows 7 kompyuterda bu faylni ishga tushirmang: unga faqat brauzer kerak.
2. Dastur Docker’ni, alohida demo PostgreSQL’ni, sun’iy ma’lumotlar va PDF’ni, keyin email bilan himoyalangan Quick Tunnel’ni tayyorlaydi. Birinchi demo bazaga migratsiya/namuna yoziladi; production `.env` yuklanmaydi. Keyingi start mavjud demo ma’lumotlarini saqlaydi.
3. Tayyor bo‘lgach HTTPS manzil konsolda va [URL.txt](../.hotelos-demo/URL.txt) faylida ko‘rinadi. Har yangi tunnel boshqa manzil olishi mumkin. Bir vaqtning o‘zida qayta-qayta START bosmang.
4. Windows 7 / Chrome 109’da shu **aniq HTTPS manzil**ni oching. Cloudflare email oynasiga `oromhotel44@gmail.com` kiriting va kelgan bir martalik PIN bilan tasdiqlang. PIN’ni zamonaviy telefon/kompyuterdan olishingiz mumkin. Gmail parolini bu demo yoki Cloudflare PIN formasiga kiritmang.
5. Keyingi HotelOS login oynasida `demo_reception` hisobidan foydalaning. Demo paroli asosiy kompyuterdagi himoyalangan [DEMO-LOGIN.txt](../.hotelos-demo/DEMO-LOGIN.txt) faylida. Production administrator parolini ishlatmang. Parol konsol/log/public sahifaga chiqarilmaydi.
6. **Xonalar**, **Mijozlar**, **Yashashlar**, **Hujjatlar** bo‘limlarini ko‘ring. Faqat sun’iy mehmon kiriting. Sahifani yangilab seansni tekshiring; PDF uchun **Ochish** yoki **Yuklab olish** tugmalaridan foydalaning; oxirida **Chiqish**ni bosing.
7. Demo’ni to‘xtatish uchun `STOP-HOTELOS-DEMO.bat` faylini bosing. U demo jarayonlari va demo konteynerini to‘xtatadi; bazani/volume’ni o‘chirmaydi, production va Docker Desktop’ni to‘xtatmaydi.

Holat: `npm.cmd run demo:status`. Xatolar: `.hotelos-demo\logs\`. START uchun umumiy maksimal kutish 7 daqiqa; real tayyorlik tekshiruvlari ishlatiladi. Ishlamagan tunnel yoki API “tayyor” deb ko‘rsatilmaydi. Himoyasiz tunnelga avtomatik o‘tish mavjud emas.

**Email seansi tugasa:** ilova `Email orqali kirishni tasdiqlang` oynasini chiqaradi. **Email orqali qayta tasdiqlash** havolasini bosing: u shu demo manzilining bosh sahifasiga oddiy brauzer navigatsiyasini bajaradi. Email/PIN tasdig‘ini aynan shu brauzer profilida yakunlang, keyin demo hisobiga kiring. Eski callback manzilini qayta ochmang. Parol so‘rovi avtomatik takrorlanmaydi. PIN/parol/cookie qiymatlarini hech kimga yubormang. **Qayta tekshirish** mavjud seansni qayta tekshiradi; tarmoq uzilishi hisob paroli noto‘g‘ri degani emas. Tunnel qayta ishga tushsa URL va Cloudflare seansi yangilanadi: joriy manzilni `URL.txt` dan oling.

Cloudflare `429` qaytarsa, bu yangi tunnel yaratish limiti: startup to‘xtaydi va demo yopiq qoladi. Keyinroq qayta urinib ko‘ring; tez-tez takrorlamang. DNS yangi manzilni topmasa, tunnel hali faol ekanini tekshiring va DNS tarqalishini kuting. Server tekshiruvi uchun jarayon ichidagi Cloudflare DNS/TLS fallback mavjud; u Windows yoki brauzer DNS sozlamalarini o‘zgartirmaydi. Mijoz kompyuterida manzilning odatiy DNS/TLS orqali ochilishi alohida tekshiriladi. Sertifikat ogohlantirishlarini chetlab o‘tmang.

Next.js/Tailwind interfeysi o‘rniga bu demo alohida, klassik JavaScript/CSS interfeysidan foydalanadi. Bu production interfeysning barcha amallarini eski brauzerga ko‘chirish loyihasi emas. Chrome 109 va Windows 7 yangilanishsiz qolgan; faqat sun’iy demo uchun foydalaning. Haqiqiy mehmonxona ishlarini qo‘llab-quvvatlanadigan tizimda bajaring.

Tekshiruvlar: demo to‘xtatilganda `npm.cmd run test:demo`. U faqat alohida demo bazada sun’iy test yozuvlari qo‘shadi. [Batafsil hisobot](../CLOUDFLARE-INTEGRATION-REPORT.md) real va simulyatsiya natijalarini ajratadi.
