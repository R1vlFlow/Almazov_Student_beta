import {copyFile,mkdir,readFile} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
export async function configureAndroidNotifications(project=root){
 const manifest=await readFile(join(project,'android/app/src/main/AndroidManifest.xml'),'utf8');
 if(!manifest.includes('<application'))throw Error('Android application manifest is missing');
 const icon=join(project,'android/app/src/main/res/drawable/ic_stat_almazov.xml');await mkdir(dirname(icon),{recursive:true});
 await copyFile(join(root,'native/android/ic_stat_almazov.xml'),icon);
 return icon;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){await configureAndroidNotifications();console.log('Android notification icon configured. Permissions are supplied by the official plugin manifest.');}
