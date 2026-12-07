import contextlib, importlib.util, io, json, os, shutil, subprocess, sys, tempfile, threading, unittest, zipfile
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from email.message import Message
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'engine'))
import archive as A

CID='course-v1:DelftX+MoDS1x+3T2026'
HOME='https://learning.edx.org/course/'+CID+'/home'
class Fixture:
    def data(self,u):
        if u.endswith('/me'):return {'username':'fixture'}
        if '/outline/' in u:return {'handouts_html':'<a href="/assets/notes.pdf?sig=private">Notes</a>'}
        assert 'username=fixture' in u and '%2B' in u
        return {'root':'c','blocks':{'c':{'type':'course','children':['ch']},'ch':{'type':'chapter','display_name':'Week 1','children':['v','quiz','x']},'v':{'type':'video','display_name':'Intro & notes','student_view_url':'https://courses.edx.org/xblock/v'},'quiz':{'type':'problem'},'x':{'type':'html','student_view_url':'https://courses.edx.org/xblock/x'}}}
    def body(self,u):
        if u.endswith('/x'):return b'<p>Reading only</p>'
        return b'<a href="https://assets.example/intro.mp4?sig=private">Download video file</a><a href="/captions?format=srt">Download SubRip (.srt) file</a><a href="/assets/notes.pdf?sig=private">duplicate</a><video src="stream.m3u8"></video>'
    def open(self,u):
        raw=b'%PDF-1.4 sample' if 'notes' in u else (b'1\n00:00:00,000 --> 00:00:01,000\nHello' if 'captions' in u else b'video fixture')
        r=io.BytesIO(raw);r.headers=Message();r.headers['Content-Type']='application/octet-stream';r.headers['Content-Length']=str(len(raw));return r

class ArchiveTests(unittest.TestCase):
    def test_home(self):
        self.assertEqual(A.course_id(HOME),CID);self.assertEqual(A.course_id(HOME.replace('+','%2B')),CID)
        with self.assertRaises(ValueError): A.course_id('$ yt-dlp '+HOME)
    def test_discover_and_zip(self):
        s=Fixture();assets,miss=A.discover(s,CID)
        self.assertEqual([a['kind'] for a in assets],['handout','video','transcript'])
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'out.zip';v=A.archive(assets,miss,s,p,CID)
            with zipfile.ZipFile(p) as z:
                self.assertIsNone(z.testzip());self.assertEqual(len(v['files']),3);self.assertEqual(len(v['skipped']),2)
                self.assertEqual(z.read(v['files'][0]['file']),b'%PDF-1.4 sample')
                self.assertNotIn('sig=private',z.read('manifest.json').decode());self.assertIn('Intro &amp; notes',z.read('index.html').decode())
                self.assertTrue(v['files'][2]['file'].endswith('.srt'))
    def test_mid_download_failure_and_limit(self):
        with tempfile.TemporaryDirectory() as d:
            s=Fixture();items,skip=A.discover(s,CID);r=A.archive(items,skip,s,Path(d)/'o',CID,15)
            self.assertEqual(len(r['files']),1);self.assertTrue(any(x['reason']=='Archive size budget exceeded' for x in r['skipped']))
    def test_no_empty_or_overwritten_zip(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'out.zip'
            with patch.object(sys,'argv',['engine',HOME,'-o',str(p)]),patch.object(A,'Session',return_value=Fixture()),patch.object(A,'discover',return_value=([],[])):
                with self.assertRaisesRegex(ValueError,'No downloadable materials'): A.main()
            self.assertFalse(p.exists());p.write_bytes(b'original')
            with patch.object(sys,'argv',['engine',HOME,'-o',str(p)]):
                with self.assertRaisesRegex(ValueError,'already exists'): A.main()
            self.assertEqual(p.read_bytes(),b'original')
    def test_does_not_infer_playback_sources(self):
        self.assertFalse(list(A.assets('<video src="a.mp4"></video><a href="stream.m3u8">Watch</a>',HOME)))
    def test_manual_download_links(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"links.tsv";p.write_text("video\tLecture 1\thttps://cdn.example/1.mp4\n"*2)
            items=A.supplied_links(p);self.assertEqual(len(items),1);self.assertEqual(items[0]["ext"],".mp4")
            p.write_text("not-a-download")
            with self.assertRaisesRegex(ValueError,"line 1"): A.supplied_links(p)
    def test_scoped_cookie_jar(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'jar';p.write_text('# Netscape HTTP Cookie File\n.edx.org\tTRUE\t/\tTRUE\t2147483647\tsessionid\tedx-fixture\n.example.org\tTRUE\t/\tTRUE\t2147483647\tother\tunrelated\n')
            s=A.Session(cookiefile=str(p))
            proc=next(h for h in s.client.handlers if hasattr(h,'cookiejar'))
            for host,expected in [('courses.edx.org','sessionid=edx-fixture'),('cdn.example.org',None)]:
                req=A.R.Request('https://'+host+'/');proc.cookiejar.add_cookie_header(req);self.assertEqual(req.get_header('Cookie'),expected)
    def test_course_sites(self):
        self.assertEqual(A.provider('https://www.coursera.org/learn/machine-learning/home/week/1'),('coursera','machine-learning','https://www.coursera.org/learn/machine-learning'))
        self.assertEqual(A.provider('https://www.udemy.com/course/python_basics-2/learn/lecture/1234?start=0'),('udemy','python_basics-2','https://www.udemy.com/course/python_basics-2/'))
        self.assertIsNone(A.provider('https://www.youtube.com/watch?v=abcdefghijk'));self.assertIsNone(A.course_id('https://www.coursera.org/learn/x'))
        for bad in ('https://www.coursera.org/specializations/deep-learning','https://www.udemy.com/user/someone/','https://www.udemy.com/course/'):
            with self.assertRaises(ValueError): A.provider(bad)
    def test_site_cookies_are_scoped(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'jar';p.write_text('# Netscape HTTP Cookie File\n.coursera.org\tTRUE\t/\tTRUE\t2147483647\tCAUTH\tc\nwww.udemy.com\tFALSE\t/\tTRUE\t2147483647\taccess_token\tu\n.edx.org\tTRUE\t/\tTRUE\t2147483647\tsessionid\te\n.notcoursera.org\tTRUE\t/\tTRUE\t2147483647\tx\ty\n')
            self.assertEqual([c.name for c in A.site_cookies(None,str(p),'coursera.org')],['CAUTH'])
            self.assertEqual([c.name for c in A.site_cookies(None,str(p),'udemy.com')],['access_token'])
    def test_published_video_downloads_from_the_blocks_api(self):
        mp4={'encoded_videos':{'hls':{'url':'https://edx-video.net/a/master.m3u8'},'mobile_low':{'url':'https://edx-video.net/a/low.mp4'},'desktop_mp4':{'url':'https://edx-video.net/a/desktop.mp4'}},'transcripts':{'es':'https://courses.edx.org/t/es','en':'https://courses.edx.org/t/en'},'only_on_web':False}
        items,_=A.published({'display_name':'Lecture 1','student_view_data':mp4})
        self.assertEqual([(i['kind'],i['url'],i['ext']) for i in items],[('video','https://edx-video.net/a/desktop.mp4','.mp4'),('transcript','https://courses.edx.org/t/en','.srt')])
        tube,_=A.published({'display_name':'L2','student_view_data':{'encoded_videos':{'youtube':{'url':'https://www.youtube.com/watch?v=abcdefghijk'}},'transcripts':{}}})
        self.assertEqual([(i['kind'],i.get('via')) for i in tube],[('video','youtube')])
        self.assertEqual(A.published({'student_view_data':{'only_on_web':True,'encoded_videos':mp4['encoded_videos']}}),([],'Video plays on the web only'))
        self.assertEqual(A.published({'student_view_data':{'encoded_videos':{'hls':{'url':'https://edx-video.net/a/master.m3u8'}},'transcripts':{'en':'https://evil.example/t'}}})[0],[])
        self.assertEqual(A.published({'type':'video'}),(None,''))
        class Api(Fixture):
            def data(self,u):
                if u.endswith('/me') or '/outline/' in u:return super().data(u)
                assert 'student_view_data=video' in u
                return {'root':'c','blocks':{'c':{'type':'course','children':['a','b','w']},'a':{'type':'video','display_name':'Lecture 1','student_view_data':mp4},'b':{'type':'video','display_name':'Old style','student_view_url':'https://courses.edx.org/xblock/v'},'w':{'type':'video','display_name':'Web','student_view_data':{'only_on_web':True}}}}
        out,err=io.StringIO(),io.StringIO()
        with contextlib.redirect_stdout(out),contextlib.redirect_stderr(err): items,miss=A.discover(Api(),CID)
        self.assertEqual([(i['kind'],i['section']) for i in items],[('handout','Course handouts'),('video','Lecture 1'),('transcript','Lecture 1'),('video','Old style'),('transcript','Old style')])
        self.assertEqual(miss,[{'section':'Web','reason':'Video plays on the web only'}])
        self.assertEqual(out.getvalue(),'');self.assertIn('Found 5 files',err.getvalue());self.assertNotIn('sig=private',err.getvalue())
    def test_signin_report_names_sites_only(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'jar';p.write_text('# Netscape HTTP Cookie File\n.edx.org\tTRUE\t/\tTRUE\t2147483647\tedxloggedin\ttrue\n.coursera.org\tTRUE\t/\tTRUE\t2147483647\t_ga\tanonymous\n')
            self.assertEqual(A.signin(None,str(p)),{'edX':True,'Coursera':False,'Udemy':False})
            out=io.StringIO()
            with patch.object(sys,'argv',['engine','--signin','--cookies',str(p)]),contextlib.redirect_stdout(out): A.main()
            self.assertEqual(json.loads(out.getvalue()),{'edX':True,'Coursera':False,'Udemy':False})
    def test_skip_reasons_never_echo_the_message(self):
        log=A.Log()
        with contextlib.redirect_stderr(io.StringIO()):
            log.error('ERROR: [udemy] 4455: This video is DRM protected; https://cdn.example/v.mpd?token=private')
            log.error('ERROR: [coursera] intro-9: Unable to download JSON metadata: HTTP Error 403: Forbidden')
            log.error('ERROR: something odd at https://cdn.example/?sig=private')
        self.assertEqual(log.skipped,[{'section':'Lecture 4455','reason':'DRM-protected lecture, not downloaded'},{'section':'Lecture intro-9','reason':'Not available to this account'},{'section':'Course item','reason':'Download failed or access denied'}])
        self.assertNotIn('private',json.dumps(log.skipped))
    def test_course_needs_that_sites_sign_in(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'jar';p.write_text('# Netscape HTTP Cookie File\n.edx.org\tTRUE\t/\tTRUE\t2147483647\tsessionid\te\n')
            if importlib.util.find_spec('yt_dlp'):
                with self.assertRaisesRegex(ValueError,'No Udemy sign-in'): A.course('udemy','https://www.udemy.com/course/x/',Path(d)/'o.zip',None,str(p))
            with patch.object(sys,'argv',['engine','https://www.coursera.org/learn/x','-o',str(Path(d)/'c.zip')]):
                with self.assertRaisesRegex(ValueError,'Coursera needs your sign-in'): A.main()
            with patch.object(sys,'argv',['engine','https://youtu.be/abcdefghijk','-o',str(Path(d)/'v.zip'),'--cookies',str(p)]):
                with self.assertRaisesRegex(ValueError,'edX, Coursera and Udemy'): A.main()
    @unittest.skipUnless(importlib.util.find_spec('yt_dlp') and shutil.which('ffmpeg'),'needs yt-dlp and ffmpeg')
    def test_real_ytdlp_course_run(self):
        from functools import partial
        with tempfile.TemporaryDirectory() as d:
            web=Path(d)/'web';web.mkdir();f=web/'lecture.mp4'
            subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=black:s=64x64:d=0.3','-c:v','mpeg4','-y',str(f)],check=True)
            jar=Path(d)/'jar';jar.write_text('# Netscape HTTP Cookie File\n.coursera.org\tTRUE\t/\tTRUE\t2147483647\tCAUTH\tfixture\n.edx.org\tTRUE\t/\tTRUE\t2147483647\tsessionid\tother\n')
            with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(web))) as h:
                t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
                try:
                    page=f'http://127.0.0.1:{h.server_port}/lecture.mp4'
                    with contextlib.redirect_stderr(io.StringIO()):
                        r=A.course('coursera',page,Path(d)/'course.zip',None,str(jar),label='fixture')
                        small=A.course('coursera',page,Path(d)/'small.zip',None,str(jar),max_bytes=10)
                        gone=A.course('coursera',page.replace('lecture','missing'),Path(d)/'gone.zip',None,str(jar))
                    self.assertEqual(r['title'],'Coursera course fixture');self.assertEqual([x['bytes'] for x in r['files']],[f.stat().st_size]);self.assertEqual(r['files'][0]['kind'],'video')
                    with zipfile.ZipFile(Path(d)/'course.zip') as z:
                        self.assertIsNone(z.testzip());self.assertEqual(z.read(r['files'][0]['file']),f.read_bytes())
                        self.assertFalse([n for n in z.namelist() if 'cookie' in n.lower()]);self.assertNotIn('fixture"',z.read('manifest.json').decode().replace('course fixture"',''))
                    self.assertFalse(small['files']);self.assertTrue(small['skipped'])
                    self.assertFalse(gone['files']);self.assertEqual(len(gone['skipped']),1)
                    self.assertFalse([x for x in Path(d).iterdir() if x.name.startswith('tmp')])
                finally:h.shutdown();t.join()
    @unittest.skipUnless(importlib.util.find_spec('yt_dlp') and shutil.which('ffmpeg'),'needs yt-dlp and ffmpeg')
    def test_real_ytdlp_on_local_video(self):
        from functools import partial
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'fixture.mp4';subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','color=black:s=64x64:d=0.3','-c:v','mpeg4','-y',str(f)],check=True)
            with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=d)) as h:
                t=threading.Thread(target=h.serve_forever,daemon=True);t.start()
                try:
                    with patch.object(A,'url',side_effect=lambda x:x): r=A.video(f'http://127.0.0.1:{h.server_port}/fixture.mp4',Path(d)/'result.zip')
                    self.assertEqual(r['files'][0]['bytes'],f.stat().st_size)
                finally:h.shutdown();t.join()
if __name__=='__main__':unittest.main()
