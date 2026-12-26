using FluentAssertions;
using OneSGetDatabases.Core.Models;
using OneSGetDatabases.Core.Services;
using Xunit;

namespace OneSGetDatabases.Tests;

public class IisPublicationServiceTests
{
    private const string AppHostXml = """
        <?xml version="1.0" encoding="UTF-8"?>
        <configuration>
          <system.applicationHost>
            <sites>
              <site name="Default Web Site" id="1">
                <application path="/" applicationPool="DefaultAppPool">
                  <virtualDirectory path="/" physicalPath="%SystemDrive%\inetpub\wwwroot" />
                  <virtualDirectory path="/Legacy" physicalPath="D:\pub\Legacy" />
                </application>
                <application path="/demohr_Petrov" applicationPool="1C">
                  <virtualDirectory path="/" physicalPath="C:\inetpub\wwwroot\demohr_Petrov" />
                </application>
                <bindings>
                  <binding protocol="http" bindingInformation="*:8080:" />
                </bindings>
              </site>
            </sites>
          </system.applicationHost>
        </configuration>
        """;

    [Fact]
    public void ParseApplicationHost_ReturnsApplicationsAndVirtualDirectories()
    {
        var apps = IisPublicationService.ParseApplicationHost(AppHostXml);

        apps.Select(a => a.AppPath).Should().Equal("/", "/Legacy", "/demohr_Petrov");
        apps[2].PhysicalPath.Should().Be(@"C:\inetpub\wwwroot\demohr_Petrov");
        apps[2].Bindings.Should().ContainSingle();
        apps[0].AppPool.Should().Be("DefaultAppPool");
        apps[2].AppPool.Should().Be("1C");
    }

    [Fact]
    public void ParseVrd_ExtractsServersAndRef()
    {
        const string vrd = """
            <?xml version="1.0" encoding="UTF-8"?>
            <point xmlns="http://v8.1c.ru/8.2/virtual-resource-system" base="/demohr_Petrov"
                   ib="Srvr=&quot;lab-s-app-dev:5541,lab-s-app-dev2:5541&quot;;Ref=&quot;demohr_Petrov&quot;;" enable="false" />
            """;

        var info = IisPublicationService.ParseVrd(vrd);

        info.Should().NotBeNull();
        info!.Ref.Should().Be("demohr_Petrov");
        info.Servers.Should().Equal("lab-s-app-dev:5541", "lab-s-app-dev2:5541");
    }

    [Fact]
    public void ParseVrd_FileInfobase_IsIgnored()
    {
        const string vrd = """<point base="/demo" ib="File=&quot;C:\bases\demo&quot;;" />""";
        IisPublicationService.ParseVrd(vrd).Should().BeNull();
    }

    [Theory]
    [InlineData(@"%SystemDrive%\inetpub\wwwroot\X", @"\\iis01\C$\inetpub\wwwroot\X")]
    [InlineData(@"D:\pub\X", @"\\iis01\D$\pub\X")]
    [InlineData(@"\\files\pub\X", @"\\files\pub\X")]
    public void ToAdminSharePath_ConvertsLocalPaths(string local, string expected)
    {
        IisPublicationService.ToAdminSharePath("iis01", IisPublicationService.ExpandIisVariables(local)).Should().Be(expected);
    }

    [Theory]
    [InlineData("/demohr25", "demohr25", true)]
    [InlineData("/DemoHR25", "demohr25", true)]
    [InlineData("/demohr25/", "demohr25", true)]
    [InlineData("/site/demohr25", "demohr25", true)]
    [InlineData("/demohr25_", "demohr25", false)]
    [InlineData("/DocMng_Web", "DocMng", false)]
    [InlineData("/DocMngCorp", "DocMng", false)]
    [InlineData("/", "DocMng", false)]
    public void IsNamedAfterBase_OnlyPublicationNamedLikeTheBase(string appPath, string baseName, bool expected)
    {
        IisPublicationService.IsNamedAfterBase(appPath, baseName).Should().Be(expected);
    }

    [Fact]
    public void BuildUrl_UsesConfiguredBaseUrlOrSiteBinding()
    {
        var app = IisPublicationService.ParseApplicationHost(AppHostXml)[2];

        IisPublicationService.BuildUrl("http://app-dev.service.consul/", app, "iis01.corp.local")
            .Should().Be("http://app-dev.service.consul/demohr_Petrov");
        IisPublicationService.BuildUrl(null, app, "iis01.corp.local")
            .Should().Be("http://iis01.corp.local:8080/demohr_Petrov");
    }

    private static InfoBaseItem Base(string name, string cluster) => new() { Name = name, Cluster = cluster };

    private static IisPublication Pub(string refName, string url, params string[] servers) => new()
    {
        Host = "iis01", SiteName = "Default Web Site", AppPath = "/" + refName, Url = url,
        IbRef = refName, IbServers = [.. servers]
    };

    [Fact]
    public void SelectDisplayPublications_PreservesDistinctTrailingUnderscorePaths()
    {
        var item = Base("demohr", "iis01:1540");
        var ordinary = Pub("demohr", "http://iis01/demohr");
        var underscored = Pub("demohr", "http://iis01/demohr_") with { AppPath = "/demohr_" };
        var consul = underscored with { Url = "http://app-demohr.service.consul/demohr_" };
        var unrelated = ordinary with { AppPath = "/demohr_Web", Url = "http://iis01/demohr_Web" };
        var foreign = underscored with { Host = "iis02", AppPath = "/demohr__", Url = "http://iis02/demohr__" };

        IisPublicationService.SelectDisplayPublications([foreign, unrelated, underscored, ordinary, consul], item)
            .Select(pub => pub.Url)
            .Should().Equal("http://iis01/demohr", "http://app-demohr.service.consul/demohr_");
        IisPublicationService.SelectDisplayPublications([underscored], item)
            .Should().ContainSingle().Which.Url.Should().Be("http://iis01/demohr_");
    }

    [Fact]
    public void PickMainPublication_PrefersConsulAddress()
    {
        var direct = Pub("DemoApp", "http://app05.corp.local/DemoApp");
        var consul = Pub("DemoApp", "http://app-demoapp.service.consul/DemoApp");

        IisPublicationService.PickMainPublication([direct, consul]).Should().BeSameAs(consul);
        IisPublicationService.PickMainPublication([direct]).Should().BeSameAs(direct);
        IisPublicationService.PickMainPublication([]).Should().BeNull();
    }

    [Theory]
    [InlineData("lab-s-app17", "lab-s-app17:1540", "", true)]
    [InlineData("LAB-S-APP17.example.int", "lab-s-app17:1540", "", true)]
    [InlineData("lab-s-app03", "lab-s-app17:1540", "", false)]
    [InlineData("lab-s-app03", "lab-s-app17:1540", "lab-s-app03", true)]
    [InlineData("lab-s-app03", "lab-s-app17:1540", "lab-s-app05", false)]
    public void IsOnBaseServer_OnlyClusterOrConsulServer(string iisHost, string cluster, string consulHost, bool expected)
    {
        var item = new InfoBaseItem { Name = "Revision", Cluster = cluster, ConsulHost = consulHost };
        var pub = Pub("Revision", "http://" + iisHost + "/Revision") with { Host = iisHost };

        IisPublicationService.IsOnBaseServer(pub, item).Should().Be(expected);
    }

    [Fact]
    public void PickMainPublication_PrefersExactNameCase()
    {
        var lower = Pub("demoapp", "http://app05.corp.local/demoapp");
        var exact = Pub("DemoApp", "http://app06.corp.local/DemoApp");

        IisPublicationService.PickMainPublication([lower, exact], "DemoApp").Should().BeSameAs(exact);
    }

    [Fact]
    public void MatchPublications_ByNameAndHost_NarrowedByPort()
    {
        var onDev5540 = Base("demohr_Petrov", "lab-s-app-dev:5540");
        var onDev1540 = Base("demohr_Petrov", "lab-s-app-dev:1540");
        var other = Base("Other", "lab-s-app-dev:5540");

        var map = IisPublicationService.MatchPublications(
            [onDev5540, onDev1540, other],
            [Pub("demohr_Petrov", "http://app-dev.service.consul/demohr_Petrov", "lab-s-app-dev.corp.local:5541")]);

        map.Should().ContainKey(onDev5540);
        map.Should().NotContainKey(onDev1540);
        map.Should().NotContainKey(other);
    }

    [Fact]
    public void MatchPublications_AliasHost_MatchesUniqueNameOnly()
    {
        var unique = Base("Unique_Base", "lab-s-app01:1540");
        var dupA = Base("Dup", "lab-s-app01:1540");
        var dupB = Base("Dup", "lab-s-app02:1540");

        var map = IisPublicationService.MatchPublications(
            [unique, dupA, dupB],
            [
                Pub("Unique_Base", "http://x/Unique_Base", "app.service.consul"),
                Pub("Dup", "http://x/Dup", "app.service.consul")
            ]);

        map[unique].Select(p => p.Url).Should().Equal("http://x/Unique_Base");
        map.Should().NotContainKey(dupA);
        map.Should().NotContainKey(dupB);
    }

    [Theory]
    [InlineData("http://iis01/UPP_Talant", "app-upp.service.consul", "iis01.corp.local", null, "http://app-upp.service.consul/UPP_Talant")]
    [InlineData("http://iis01:8080/upp", "app-upp.service.consul", "iis01", null, "http://app-upp.service.consul:8080/upp")]
    [InlineData("http://iis01/demohr_", "app-upp.service.consul", "iis01", null, "http://app-upp.service.consul/demohr_")]
    [InlineData("http://app-dev.service.consul/upp", "app-upp.service.consul", "iis01", "http://app-dev.service.consul", "http://app-upp.service.consul/upp")]
    [InlineData("http://iis01/upp", "app-upp.service.consul", "iis02", null, "http://iis01/upp")]
    [InlineData("http://iis01/upp", "Отсутствует", "", null, "http://iis01/upp")]
    [InlineData("http://portal.corp/upp", "app-upp.service.consul", "iis01", null, "http://portal.corp/upp")]
    [InlineData("http://app-dev.service.consul/UTD_Test", "app-UTD_Test.service.consul", "iis01", "http://app-dev.service.consul", "http://app-dev.service.consul/UTD_Test")]
    [InlineData("http://iis01/UTD_Test", "app-UTD_Test.service.consul", "iis01", null, "http://iis01/UTD_Test")]
    public void WithConsulUrl_UsesBaseConsulNameOnlyForSameServer(string url, string consul, string consulHost, string? baseUrl, string expected)
    {
        var item = new InfoBaseItem { Name = "upp", Consul = consul, ConsulHost = consulHost };
        var pub = Pub("upp", url);

        IisPublicationService.WithConsulUrl(pub, item, baseUrl).Url.Should().Be(expected);
    }
}
