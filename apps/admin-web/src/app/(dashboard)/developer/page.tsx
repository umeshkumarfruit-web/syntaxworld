import { redirect } from 'next/navigation';

/** Developer console ab alag panel mein hai */
export default function DeveloperRedirect() {
  redirect('/dev');
}
