-- Prueba de editar y eliminar usuarios. Termina con un error intencional para deshacer todo.
do $$
declare
  ca uuid := gen_random_uuid(); cb uuid := gen_random_uuid();
  ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ue2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  r text := '';
begin
  insert into public.companies(id,name,prefix) values (ca,'Comercio A','CA'),(cb,'Comercio B','CB');
  insert into auth.users(id,email) values (ua,'ua@t.local'),(ue,'ue@t.local'),(ue2,'ue2@t.local'),(ub,'ub@t.local'),(us,'us@t.local');
  insert into public.profiles(id,company_id,role,name,username) values
    (ua,ca,'admin','Admin A','t.u.a'),(ue,ca,'empleado','Vend A','t.u.e'),(ue2,ca,'empleado','Vend A2','t.u.e2'),(ub,cb,'empleado','Vend B','t.u.b'),(us,null,'super','Super','t.u.s');
  insert into public.shifts(company_id,user_id) values (ca,ue);
  insert into public.audit_log(company_id,user_id,action) values (ca,ue2,'Cambió su contraseña');

  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.update_user(ue,'Vendedora A','empleado'); r := r||' | admin edita nombre de su vendedor: OK'; exception when others then r := r||' | ADMIN NO PUDO EDITAR: '||sqlerrm; end;
  begin perform public.update_user(ue,'Vendedora A','admin'); r := r||' | ADMIN ASCENDIÓ A VENDEDOR'; exception when others then r := r||' | admin no cambia roles: OK'; end;
  begin perform public.update_user(ub,'X','empleado'); r := r||' | ADMIN EDITÓ USUARIO DE B'; exception when others then r := r||' | admin no edita usuarios de B: OK'; end;
  begin perform public.delete_user(ub); r := r||' | ADMIN BORRÓ USUARIO DE B'; exception when others then r := r||' | admin no borra usuarios de B: OK'; end;
  begin perform public.delete_user(ue); r := r||' | BORRÓ USUARIO CON MOVIMIENTOS'; exception when others then r := r||' | usuario con movimientos no se borra: OK'; end;
  begin perform public.delete_user(ue2); r := r||' | admin borra vendedor sin movimientos: OK'; exception when others then r := r||' | NO PUDO BORRAR: '||sqlerrm; end;
  execute 'reset role';
  r := r||' | perfil borrado: '||(not exists(select 1 from public.profiles where id=ue2))::text||' | cuenta borrada: '||(not exists(select 1 from auth.users where id=ue2))::text
        ||' | actividad conservada: '||(select action from public.audit_log where action like 'Cambió su contraseña [t.u.e2]' limit 1);

  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.update_user(ue2,'X','empleado'); r := r||' | VENDEDOR EDITÓ'; exception when others then r := r||' | vendedor no edita usuarios: OK'; end;
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.update_user(ub,'Vend B','admin'); r := r||' | super cambia rol: OK'; exception when others then r := r||' | SUPER NO PUDO: '||sqlerrm; end;
  begin perform public.update_user(us,'Super','admin'); r := r||' | SUPER SE EDITÓ A SÍ MISMO'; exception when others then r := r||' | super no se modifica a sí mismo: OK'; end;
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
