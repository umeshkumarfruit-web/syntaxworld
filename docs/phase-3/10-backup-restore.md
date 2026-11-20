# P3-10 · Backup & Restore

## Backup
```powershell
cd C:\CoachingERP\syntaxworld
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
```
- `pg_dump` custom format (compressed) mein backup leta hai: `database\backups\syntax_world_erp-<yyyyMMdd-HHmmss>.dump` (git ignored).
- Password nahi maangta, kyunki `pgpass.conf` use hota hai.
- Backup ke baad `pg_restore -l` se check karta hai ki file padhi ja sakti hai.
- Sabse naye 14 backups rakhta hai (`-Keep 14`; `-Keep 0` = kabhi mat hatao).
- Database mein kuch nahi badalta, sirf padhta hai.
- **Uploaded files** (`storage\`) DB backup mein nahi hoti. Unhe alag se copy karein (neeche dekhein).

Options: `-Database syntax_world_erp_test`, `-Keep 5`.

## Restore (safe mode)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\restore-db.ps1 `
  -File database\backups\syntax_world_erp-20261120-155922.dump `
  -TargetDatabase syntax_world_erp_restored
```
- Restore **hamesha ek NAYE database** mein hota hai. Agar us naam ka DB pehle se ho, to script mana kar deti hai. Maujood DB ko kabhi overwrite ya drop nahi karti.
- Restore ke baad zaroori tables ke counts dikhati hai.
- Sab sahi lage to `apps\backend\.env` ke `DATABASE_URL` mein DB ka naam badlein, API restart karein aur `/api/v1/health` check karein.
- Purana DB tab tak rakhein jab tak naya poori tarah verify na ho jaaye.

## Verified (2026-11-20)
Test DB ka round-trip (backup se restore):

| | institutes | users | audit_logs | triggers | CHECKs |
|---|---|---|---|---|---|
| Original | 34 | 253 | 337 | 12 | 8 |
| Restored | 34 | 253 | 337 | 12 | 8 |

Usi naam par dobara restore karne par script ne mana kiya (exit 1). Check DB baad mein hata diya gaya. Dev DB ka pehla asli backup bhi ban gaya hai (`syntax_world_erp-20261120-155922.dump`).

## Files ka backup
```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
Compress-Archive -Path C:\CoachingERP\syntaxworld\storage\* -DestinationPath "C:\CoachingERP\syntaxworld\database\backups\storage-$stamp.zip"
```
(`storage\test-run` test files hain. Unhe backup karne ki zaroorat nahi.)

## Achhi aadatein
1. **3-2-1 rule:** 3 copies, 2 alag jagah, 1 PC ke bahar (pen drive ya Google Drive). PC kharab hua to sirf `database\backups` kaafi nahi hoga.
2. Har hafte ek baar restore karke dekhein. Jo backup kabhi restore karke nahi dekha, uspar bharosa nahi kar sakte.
3. Backup files mein students ka personal data hota hai. Inhe kisi ko share na karein, aur bahar rakhein to encrypted drive mein rakhein.
4. Roz ka automatic backup: Windows Task Scheduler mein `backup-db.ps1` daily chala sakte hain. Yeh owner ki permission se set karenge.
