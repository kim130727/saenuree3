SET LOCAL search_path = pg_catalog, public, ea, pg_temp;

CREATE OR REPLACE FUNCTION ea.chair(uid integer) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM auth_user_groups ug JOIN auth_group g ON g.id=ug.group_id
    WHERE ug.user_id=uid AND g.name='CHAIR')
$$;

CREATE OR REPLACE FUNCTION ea.name_of(uid integer) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(p.full_name,''),nullif(u.first_name,''),u.username)
    FROM auth_user u LEFT JOIN accounts_profile p ON u.id=p.user_id WHERE u.id=uid
$$;

CREATE OR REPLACE FUNCTION ea.accounts(uid integer, op text, p jsonb, fresh text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  usr auth_user%ROWTYPE;
  login text := trim(p->>'username');
  target integer;
  gid integer;
  result jsonb;
  manage boolean;
  appoint boolean;
BEGIN
  IF op='signup' THEN
    IF lower(login)='admin' THEN RAISE EXCEPTION 'reserved' USING ERRCODE='23505'; END IF;
    INSERT INTO auth_user(username,password,email,first_name,last_name,is_active,is_staff,is_superuser,date_joined)
      VALUES(login,'bcrypt_sha256$'||crypt(p->>'hash',gen_salt('bf',12)),p->>'email','','',true,false,false,now())
      RETURNING * INTO usr;
    INSERT INTO accounts_profile(user_id,full_name,role,pungsam_cho,pungsam_cho_date,pungsam_first,pungsam_first_date,
      pungsam_gi,pungsam_gi_date,leader_course,leader_course_date,leader_status)
      VALUES(usr.id,p->>'full_name','MEMBER','','','','','','','','','');
  ELSIF op='login' THEN
    SELECT * INTO usr FROM auth_user WHERE username=login AND is_active FOR UPDATE;
    IF NOT FOUND OR left(usr.password,14)<>'bcrypt_sha256$' OR
       replace(usr.password,'$2b$','$2a$') IS DISTINCT FROM 'bcrypt_sha256$'||crypt(p->>'hash',replace(substring(usr.password FROM 15),'$2b$','$2a$')) THEN
      RETURN '{"error":"아이디 또는 비밀번호를 확인하세요.","status":401}';
    END IF;
  ELSE
    SELECT * INTO STRICT usr FROM auth_user WHERE id=uid AND is_active;
  END IF;

  IF op IN ('login','signup','password') THEN
    IF op='password' THEN
      UPDATE auth_user SET password='bcrypt_sha256$'||crypt(p->>'hash',gen_salt('bf',12))
        WHERE id=usr.id AND replace(password,'$2b$','$2a$')='bcrypt_sha256$'||crypt(p->>'previous',replace(substring(usr.password FROM 15),'$2b$','$2a$'));
      IF NOT FOUND THEN RETURN '{"error":"현재 비밀번호를 확인하세요."}'; END IF;
      DELETE FROM ea.sessions WHERE member=usr.id;
    END IF;
    DELETE FROM ea.sessions WHERE expires<=now();
    INSERT INTO ea.sessions(digest,member) VALUES(fresh,usr.id);
    UPDATE auth_user SET last_login=now() WHERE id=usr.id;
    RETURN jsonb_build_object('id',usr.id);
  END IF;

  manage := usr.is_staff OR usr.is_superuser OR ea.chair(uid);
  IF op='group' THEN
    IF NOT manage THEN RETURN '{"error":"관리 권한이 없습니다.","status":403}'; END IF;
    target := (p->>'id')::integer;
    appoint := (p->>'appoint')::boolean;
    SELECT id INTO STRICT gid FROM auth_group WHERE name='CHAIR' FOR UPDATE;
    IF NOT EXISTS(SELECT 1 FROM auth_user WHERE id=target AND is_active) THEN
      RETURN '{"error":"회원을 찾을 수 없습니다."}';
    END IF;
    IF appoint THEN
      INSERT INTO auth_user_groups(user_id,group_id) VALUES(target,gid) ON CONFLICT DO NOTHING;
    ELSE
      DELETE FROM auth_user_groups WHERE user_id=target AND group_id=gid;
    END IF;
    UPDATE accounts_profile SET role=CASE WHEN ea.chair(target) THEN 'CHAIR' ELSE 'MEMBER' END WHERE user_id=target;
    INSERT INTO ea.admin_log(actor,target,appointed) VALUES(uid,target,appoint);
    RETURN '{"ok":true}';
  END IF;

  IF op='members' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'username',u.username,
      'name',ea.name_of(u.id),'chair',ea.chair(u.id),'staff',u.is_staff)
      || CASE WHEN usr.is_staff OR usr.is_superuser THEN
          jsonb_build_object('profile',to_jsonb(a)-'id'-'user_id'-'role','email',u.email)
         ELSE '{}'::jsonb END ORDER BY u.username),'[]') INTO result
      FROM auth_user u LEFT JOIN accounts_profile a ON a.user_id=u.id
      WHERE u.is_active AND (manage OR ea.chair(u.id) OR u.id=uid);
    RETURN result;
  END IF;

  IF op='profile' THEN
    UPDATE auth_user SET email=p->>'email' WHERE id=uid RETURNING * INTO usr;
    UPDATE accounts_profile SET full_name=p->>'full_name',phone=p->>'phone',
      pungsam_cho=p->>'pungsam_cho',pungsam_cho_date=p->>'pungsam_cho_date',
      pungsam_first=p->>'pungsam_first',pungsam_first_date=p->>'pungsam_first_date',
      pungsam_gi=p->>'pungsam_gi',pungsam_gi_date=p->>'pungsam_gi_date',
      leader_course=p->>'leader_course',leader_course_date=p->>'leader_course_date',
      leader_status=p->>'leader_status' WHERE user_id=uid;
  END IF;
  RETURN jsonb_build_object('id',usr.id,'username',usr.username,'name',ea.name_of(uid),
    'email',usr.email,'staff',usr.is_staff,'superuser',usr.is_superuser,'chair',ea.chair(uid),
    'profile',(SELECT to_jsonb(a)-'id'-'user_id'-'role' FROM accounts_profile a WHERE a.user_id=uid));
END $$;
