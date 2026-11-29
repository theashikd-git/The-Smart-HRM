require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  console.log(JSON.stringify(await p.device.findMany({select:{id:true,name:true,ipAddress:true,port:true,status:true,serialNumber:true,deviceModel:true,lastError:true,lastSyncAt:true}}), null, 1));
  console.log('punches by device', JSON.stringify(await p.devicePunch.groupBy({by:['deviceId','source'], _count:true})));
  console.log('attendance rows', await p.attendance?.count?.().catch(()=> 'n/a'));
  console.log('employees', await p.employee.count(), 'sample ids', JSON.stringify(await p.employee.findMany({take:5, select:{deviceUserId:true, user:{select:{id:true,employeeId:true}}}})));
  await p.$disconnect();
})().catch(e => { console.error(e.message); process.exit(1); });
