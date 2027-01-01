import { createContext, useContext } from 'react';

/**
 * Czy tę aplikację podopiecznego ma w ręku sam podopieczny (jego konto). `false` u trenera: „Zobacz jako {imię}”
 * i podgląd trybu podopiecznego. Funkcje bazy tylko dla podopiecznego (class_live_me, client_referrals,
 * client_staff_requests…) odmawiają wtedy trenerowi dostępu, więc ekrany o nie nie pytają.
 */
export const OwnApp = createContext(true);
export const useOwnApp = () => useContext(OwnApp);
